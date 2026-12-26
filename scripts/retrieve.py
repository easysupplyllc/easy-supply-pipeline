"""Fetch public buyer files into a review directory, never the live site.

python scripts/retrieve.py https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId=B2728648 B2728648 /tmp/review
Run on a fresh directory. Audit the manifest against the issuer before release.
"""
import time, urllib.error, argparse, concurrent.futures, hashlib, io, json, re, urllib.parse, urllib.request, zipfile
from html.parser import HTMLParser
from pathlib import Path
HOSTS={'evp.nc.gov','www.phlcontracts.phila.gov','www.citiboces.org','files.smartsites.parentsquare.com',
       'www.gwinnettcounty.gov','www.gwinnettcounty.com','www.luzernecounty.org',
       'www.buyboard.com','assets-us-01.kc-usercontent.com',
       'procurement.montgomeryschoolsmd.org','ww2.montgomeryschoolsmd.org'}
ION={k+'.ionwave.net' for k in ('aliefisd','ccsdpurchasing','mckinney','esc11','pearlandisd','pascok12','goodbuy','nboces','wflboces')}
HOSTS.update(ION)
JAG='bids.sciquest.com'
JAG_DOC='solutions-selectsite-documents.s3.amazonaws.com'
HOSTS.update([JAG,JAG_DOC])
def public_event(page,code,html):
 # Never follow Respond, authenticated detail URLs, or a neighboring event.
 matches=[]
 for row in re.findall(r'<tr\b.*?</tr>',html,re.S|re.I):
  if not re.search(r'>Open</span>',row):continue
  number=re.search(r'id="SourcingPublicSite_LABEL_NUMBER(?:_\d+)?"[^>]*>[^<]*</div>.*?class="phx data-row-content">\s*([^<]+?)\s*</div>',row,re.S)
  if not number or number[1].strip()!=code:continue
  anchors=Anchors();anchors.feed(row)
  for link,title in anchors.items:
   if ' '.join(title.split()).lower()!='view as pdf':continue
   absolute=urllib.parse.urljoin(page,link)
   u=urllib.parse.urlsplit(absolute)
   if u.scheme=='https' and u.netloc==JAG_DOC and re.fullmatch(r'/Sourcingevent/\d+-event\.pdf',u.path):
    matches.append(absolute)
 if len(matches)!=1:raise ValueError('Missing or ambiguous public event PDF')
 return {matches[0]:code+' public event PDF (inspect embedded attachment references)'}

class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args): return None
def read(url,transport=None):
 u=urllib.parse.urlsplit(url)
 if u.scheme!='https' or u.hostname not in HOSTS or u.username or u.password or u.port not in (443,None):
  raise ValueError('unsupported origin')
 if u.hostname==JAG and (u.path!='/apps/Router/PublicEvent' or not re.fullmatch('CustomerOrg=[A-Za-z0-9_-]+',u.query)):
  raise ValueError('unsupported listing')
 if u.hostname==JAG_DOC and not re.fullmatch(r'/Sourcingevent/\d+-event\.pdf',u.path):
  raise ValueError('unsupported document')
 if u.hostname in ION and not re.fullmatch(r'(?:/PublicDetail\.aspx\?(?:bidID=\d+&SourceType=1|SourceType=1&bidID=\d+)|/extract\.aspx\?e=[\w~-]+)',u.path+'?'+u.query,re.I):
  raise ValueError('unsupported public path')
 return (transport or download)(url)
MAX_FILE_BYTES=12_000_000
# An extra byte distinguishes an oversized body from an exact fit.
READ_LIMIT=MAX_FILE_BYTES+1
def download(url):
 with urllib.request.build_opener(NoRedirect()).open(url,timeout=25) as r:
  if r.status!=200:raise ValueError('partial')
  b=r.read(READ_LIMIT)
  if len(b)>MAX_FILE_BYTES:raise ValueError('oversize')
  return b
def is_event_download(url):
 u=urllib.parse.urlsplit(url)
 return (u.scheme=='https' and u.netloc=='bids01.jaggaer.com'
         and u.path=='/apps/Router/PublicEventDownload' and not u.fragment
         and set(urllib.parse.parse_qs(u.query))=={'file','auth'})

def event_child(url,event):
 u=urllib.parse.urlsplit(url)
 path=urllib.parse.unquote(u.path)
 return bool(u.scheme=='https' and u.netloc==JAG_DOC and not u.fragment and re.fullmatch(r'\d+',event)
             and re.fullmatch(r'/Sourcingevent/'+event+r'-\d+[\w .(),&+-]{1,230}\.(?:pdf|docx|xlsx)',path,re.I))

def read_child(url,event,transport=None):
 if not is_event_download(url):raise ValueError('unexpected event link')
 try:
  return (transport or download)(url)
 except urllib.error.HTTPError as e:
  redirect=e.headers.get('Location','')
  if e.code not in (302,303) or not event_child(redirect,event):raise
 # No generic redirect support. Permit only one matching buyer attachment.
 return (transport or download)(redirect)

def attachments(path,code):
 import fitz
 links={}
 with fitz.open(path) as doc:
  if not doc.is_pdf or not len(doc) or len(doc)>300:raise ValueError('review page count')
  from packet import glyph_reading
  exact=r'(?<![\w-])'+re.escape(code)+r'(?![\w-])'
  if not any(re.search(exact,glyph_reading(doc[i])[0],re.I) for i in range(min(3,len(doc)))):
   raise ValueError('confirm event number in original')
  for page in doc:
   for link in page.get_links():
    url=link.get('uri','')
    if not is_event_download(url):continue
    label=' '.join(page.get_textbox(link['from']).split())[:100]
    if not re.fullmatch(r'[\w .(),&+-]+',label):label='Attachment'
    links.setdefault(url,(page.number+1,label))
    if len(links)>24:raise ValueError('large packet')
 return links

def related_documents(path,code,event_url,listing,folder):
 event=urllib.parse.urlsplit(event_url).path.split('/')[-1].split('-')[0]
 try:links=attachments(path,code)
 except Exception as e:return [dict(label='Inspect attachment references',error=type(e).__name__)]
 rows=[]
 blocked=False
 for link,(page,label) in links.items():
  row=dict(url=listing,label=label,parentPage=page,parentFile=path.name)
  rows.append(row)
  if blocked:
   row.update(error='Deferred after denial or rate limit')
   continue
  try:
   b=read_child(link,event)
   h=hashlib.sha256(b).hexdigest()
   name=h+'.'+format_of(b)
   (folder/name).write_bytes(b)
   row.update(file=name,size=len(b),sha256=h)
  except urllib.error.HTTPError as e:
   row.update(error='HTTP '+str(e.code))
   blocked=e.code in (403,429)
  except Exception as e:row.update(error=type(e).__name__)
 return rows

class Anchors(HTMLParser):
 def __init__(self):
  super().__init__();self.items=[];self.href=None
 def handle_starttag(self,tag,attrs):
  if tag=='a':self.href=dict(attrs).get('href');self.label=''
 def handle_data(self,s):
  if self.href:self.label+=s
 def handle_endtag(self,tag):
  if tag=='a' and self.href:
   self.items.append((self.href,self.label.strip()));self.href=None
def discover(page,code,html):
 if urllib.parse.urlsplit(page).hostname==JAG:return public_event(page,code,html)
 a=Anchors();a.feed(html)
 if code.lower() not in html.lower():raise ValueError('event absent')
 if urllib.parse.urlsplit(page).hostname in ION:
  if not re.search(r'id="ctl00_mainContent_lblNumber">\s*'+re.escape(code)+r'(?=\s|<)',html,re.I):
   raise ValueError('wrong IonWave event')
  return {urllib.parse.urljoin(page,href):label[:140] for href,label in a.items
          if re.fullmatch(r'/?extract\.aspx\?e=[\w~-]+',href,re.I)}
 out={}
 for href,label in a.items:
  m=re.fullmatch(r"javascript:downloadFile\('(\d+)'\);?",href)
  if m and urllib.parse.urlsplit(page).hostname=='www.phlcontracts.phila.gov' and re.fullmatch('B[0-9]+',code):
   if urllib.parse.parse_qs(urllib.parse.urlsplit(page).query).get('docId')!=[code]:raise ValueError('wrong event')
   url='https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId='+code+'&external=true&parentUrl=close&mode=download&downloadFileNbr='+m[1]
  else:
   url=urllib.parse.urljoin(page,href.replace(' ','%20'))
   u=urllib.parse.urlsplit(url)
   if u.query or not re.search(r'\.(pdf|xlsx|docx)$|/DocumentCenter/View/\d+$',u.path,re.I):continue
   if code.lower() not in (label+url).lower() and u.hostname not in ('www.luzernecounty.org','ww2.montgomeryschoolsmd.org'):continue
  out[url]=label[:140]
 return out
def format_of(b):
 if b.startswith(b'%PDF-') and b'%%EOF' in b[-4096:]:return 'pdf'
 if b.startswith(b'PK'):
  with zipfile.ZipFile(io.BytesIO(b)) as z:
   names=z.namelist()
   if any(n.lower().endswith('vbaproject.bin') for n in names):raise ValueError('macro')
   if 'word/document.xml' in names:return 'docx'
   if 'xl/workbook.xml' in names:return 'xlsx'
 raise ValueError('invalid file')
def main():
 ap=argparse.ArgumentParser()
 ap.add_argument('--nc-file',action='append',default=[],help='Public NC attachment link copied from this event. Repeat for each addendum.')
 for key in ('page','code','output'):ap.add_argument(key)
 a=ap.parse_args();out=Path(a.output);out.mkdir(mode=0o700,exist_ok=False)
 html=read(a.page).decode('utf8','replace')
 if a.nc_file:
  if not re.fullmatch(r'https://evp\.nc\.gov/solicitations/details/\?id=[\da-f-]{36}',a.page) or not re.fullmatch(r'Doc\d+',a.code) or a.code not in html:
   raise ValueError('wrong NC event')
  found={}
  for i,url in enumerate(a.nc_file):
   if not re.fullmatch(r'https://evp\.nc\.gov/_entity/annotation/[\da-f-]{36}/[\da-f-]{36}',url):raise ValueError('not a public NC attachment')
   found[url]=a.code+' attachment '+str(i+1)+' (verify event and revision)'
 else:found=discover(a.page,a.code,html)
 if not 1<=len(found)<=40:raise SystemExit('Incomplete listing. Review manually.')
 def save(url):
  # Reduce volatile download references to the stable buyer listing.
  host=urllib.parse.urlsplit(url).hostname
  entry=dict(url=a.page if host in ION or host==JAG_DOC else url,label=found[url])
  try:
   b=read(url);h=hashlib.sha256(b).hexdigest();name=h+'.'+format_of(b)
   (out/name).write_bytes(b);entry.update(file=name,size=len(b),sha256=h)
  except urllib.error.HTTPError as e:entry.update(error="HTTP "+str(e.code))
  except Exception as e:entry.update(error=type(e).__name__)
  return entry
 if urllib.parse.urlsplit(a.page).hostname in ION:
  docs=[]
  for url in found:
   time.sleep(2)
   docs.append(save(url))
   if docs[-1].get('error') in ('HTTP 403','HTTP 429'):
    docs.extend(dict(label=found[u],error='Deferred after denial or rate limit') for u in list(found)[len(docs):])
    break
 else:
  with concurrent.futures.ThreadPoolExecutor(3) as ex:docs=list(ex.map(save,found))
 if urllib.parse.urlsplit(a.page).hostname==JAG and 'file' in docs[0]:
  docs.extend(related_documents(out/docs[0]['file'],a.code,next(iter(found)),a.page,out))
 manifest=dict(page=a.page,code=a.code,reviewRequired=True,documents=docs)
 (out/'manifest.json').write_text(json.dumps(manifest,indent=2))
 print(len(docs),'candidates',sum('file' in r for r in docs),'saved')
 if any('error' in r for r in docs):raise SystemExit('Incomplete retrieval')
if __name__=='__main__':main()

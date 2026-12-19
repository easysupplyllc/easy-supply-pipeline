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
ION={k+'.ionwave.net' for k in ('aliefisd','ccsdpurchasing','mckinney','esc11','pearlandisd','pascok12')}
HOSTS.update(ION)
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args): return None
def read(url):
 u=urllib.parse.urlsplit(url)
 if u.scheme!='https' or u.hostname not in HOSTS or u.username or u.password or u.port not in (443,None):
  raise ValueError('unsupported origin')
 if u.hostname in ION and not re.fullmatch(r'(?:/PublicDetail\.aspx\?bidID=\d+&SourceType=1|/extract\.aspx\?e=[\w~-]+)',u.path+'?'+u.query,re.I):
  raise ValueError('unsupported public path')
 with urllib.request.build_opener(NoRedirect()).open(url,timeout=25) as r:
  if r.status!=200:raise ValueError('partial')
  b=r.read(12_000_001)
  if len(b)>12_000_000:raise ValueError('oversize')
  return b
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
  entry=dict(url=url,label=found[url])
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
 manifest=dict(page=a.page,code=a.code,reviewRequired=True,documents=docs)
 (out/'manifest.json').write_text(json.dumps(manifest,indent=2))
 print(len(docs),'candidates',sum('file' in r for r in docs),'saved')
 if any('error' in r for r in docs):raise SystemExit('Incomplete retrieval')
if __name__=='__main__':main()

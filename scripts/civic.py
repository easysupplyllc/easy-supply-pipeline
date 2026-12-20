"""Public CivicEngage detail inventories only. No login, redirects or guessed files."""
import json, re
from datetime import datetime
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path

sites={'board31':'https://www.luzernecounty.org','city11':'https://www.loudoun.gov',
       'city203':'https://www.sccmo.org'}
boards={b['key']:b for name in ('boards-start','expansion')
        for b in json.loads((Path(__file__).resolve().parents[1]/'src'/(name+'.json')).read_text())
        if b['key'] in sites}


def accepts(job):
    key=job.get('feed')
    b=boards.get(key)
    return bool(b and b['format']=='civic' and b['url']==sites[key]+'/bids.aspx'
                and job.get('type')=='screen' and job.get('buyer')==b['name']
                and isinstance(job.get('label'),str) and job['label'].strip()
                and re.fullmatch(re.escape(b['url'])+r'\?bidID=[1-9][0-9]{0,8}',job.get('href') or '')
                and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._ /-]{0,79}',job.get('id') or '')
                and re.fullmatch('[0-9a-f]{24}',job.get('key') or '')
                and re.fullmatch('20[0-9]{2}-[0-9]{2}-[0-9]{2}',job.get('due') or ''))


class Detail(HTMLParser):
    """Restrict links to the single related-documents box. Ignore footer links."""
    def __init__(self):
        super().__init__()
        self.pages=[]
        self.sections=[]
        self.links=[]
        self.active=None
        self.related=False
        self.link=None
        self.boxes=0

    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='meta' and a.get('property')=='og:url':
            self.pages.append(a.get('content'))
        section=1 if tag=='table' and a.get('summary')=='Bid details' else (
            2 if tag=='table' and a.get('class')=='bidDetailSections' else None)
        if section:
            if self.active or len(self.sections)!=section-1:
                raise ValueError('ambiguous detail')
            self.active=section
            self.sections.append([])
            return
        if tag=='div' and a.get('class')=='relatedDocuments':
            if self.active!=2 or self.boxes:
                raise ValueError('ambiguous files')
            self.boxes+=1
            self.related=True
            return
        if not self.active:
            return
        if tag not in ('tr','th','td','span','strong','br','p','a','em','b','u'):
            raise ValueError('unsupported detail')
        if tag=='a':
            path=a.get('href') or ''
            if (not self.related or self.link or len(a)!=len(attrs) or set(a)-{'target','href'}
                    or not re.fullmatch('/DocumentCenter/View/[1-9][0-9]{0,9}',path)):
                raise ValueError('unverified file route')
            self.link=[path,[]]
        elif self.related and (tag!='br' or self.link):
            raise ValueError('unknown document markup')
        if tag=='tr':
            self.sections[-1].append([])

    def handle_data(self,data):
        if self.active and data.strip():
            if self.link:
                self.link[1].append(data)
            elif self.related or not self.sections[-1]:
                raise ValueError('unexpected text')
            else:
                self.sections[-1][-1].append(data)

    def handle_endtag(self,tag):
        if not self.active:
            return
        if tag=='a':
            if not self.link or not self.link[1]:
                raise ValueError('missing title')
            self.links.append((self.link[0],' '.join(' '.join(self.link[1]).split())))
            self.link=None
        elif tag=='div' and self.related and not self.link:
            self.related=False
        elif tag=='table':
            if self.related:
                raise ValueError('incomplete files')
            self.active=None


def inventory(job,html):
    if not accepts(job) or len(html.encode())>2200000:
        raise ValueError('invalid posting')
    d=Detail()
    d.feed(html)
    d.close()
    if (d.active or d.pages!=[job['href']] or len(d.sections)!=2 or
            not 1<=len(d.links)<=24 or len(set(p for p,_ in d.links))!=len(d.links)):
        raise ValueError('incomplete inventory')
    details,sections=[[' '.join(' '.join(row).split()) for row in table] for table in d.sections]
    def field(prefix):
        value,=[row[len(prefix):] for row in details if row.startswith(prefix)]
        return value
    if (re.sub(r'^Ref\.\s*#?','',field('Bid Number: '))!=job['id'] or
            field('Bid Title: ')!=job['label'] or field('Status: ')!='Open' or
            sections[-2:]!=['Related Documents:',''] or sections.count('Related Documents:')!=1 or
            len(sections)%2 or sections.count('Closing Date/Time:')!=1):
        raise ValueError('verify notice')
    pos=sections.index('Closing Date/Time:')
    close=sections[pos+1]
    when=datetime.strptime(close,'%m/%d/%Y %I:%M %p')
    if pos%2 or when.date().isoformat()!=job['due']:
        raise ValueError('verify deadline')
    rows=[]
    for path,title in d.links:
        amended=bool(re.search('addend|amend|clarification|questions|Q&A',title,re.I))
        revised=amended or bool(re.search('revis|replac|update|correct',title,re.I))
        declared=re.search(r'\((PDF|XLSX|DOCX)\)$',title,re.I)
        rows.append(dict(id='doc-'+path.split('/')[-1],locator=sites[job['feed']]+path,
                         kind='amendment' if amended else 'attachment',revised=revised,
                         extension=declared[1].lower() if declared else None))
    # Hash all detail rows and ordered document labels, excluding rotating page chrome.
    binding=json.dumps([d.pages,details,sections,d.links],ensure_ascii=True).encode()
    return dict(listingHash=sha256(binding).hexdigest(),civicClose=close,
                references=sorted(rows,key=lambda r:not r['revised']))

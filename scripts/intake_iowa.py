"""Offline Iowa DAS inventory check. Source page and public originals only."""
import re
from datetime import datetime
from html import unescape
from hashlib import sha256
import retrieve
from revisions import read_regular

HOST='https://bidopportunities.iowa.gov'
GUID=r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
def accepts(j):
    return (j.get('feed')=='ia' and j.get('type') in ('screen','recheck') and
        re.fullmatch(re.escape(HOST+'/Home/BidInfo?bidId=')+GUID,j.get('href','')) and
        re.fullmatch('[0-9a-f]{24}',j.get('key','')))

def inventory(j,html):
    if not accepts(j) or len(html)>2200000:raise ValueError('verify Iowa listing')
    def clean(t):return ' '.join(unescape(t).split())
    def field(key):
        values=re.findall(r'<label for="'+key+r'">[^<]*</label>\s*</div>\s*<div class="col-md-9">([^<]*)</div>',html)
        if len(values)!=1:raise ValueError('ambiguous listing field')
        return clean(values[0])
    close=field('Until')
    if (field('BidNumber')!=j['id'] or field('AgencyName')!=j['buyer'] or
        field('Solicitation')!=j['label'] or
        datetime.strptime(close,'%m/%d/%Y %I:%M:%S %p').date().isoformat()!=j['due']):
        raise ValueError('listing changed')
    parts=html.split('<h3>Documents/Attachments</h3>')
    if len(parts)!=2:raise ValueError('missing inventory')
    body=parts[1].split('<h3>',1)[0]
    chunks=body.split('<div class="row">')[1:]
    if (not 1<=len(chunks)<=24 or len(re.findall(r'<a\b',body,re.I))!=2*len(chunks)
        or html.count('BidOpportunityDocument/')!=2*len(chunks)):
        raise ValueError('inspect inventory')
    rows={}
    for chunk in chunks:
        previews=re.findall(r'<a href="/Home/GetBidOpportunityDocument/('+GUID+r')"[^>]*>([^<]+)</a>',chunk)
        links=re.findall(r'href="/Home/DownloadBidOpportunityDocument/('+GUID+r')"',chunk)
        if len(links)!=1 or len(previews)!=1 or links[0]!=previews[0][0] or links[0] in rows:
            raise ValueError('conflicting attachment links')
        rows[links[0]]=dict(label=clean(previews[0][1]),url=HOST+'/Home/DownloadBidOpportunityDocument/'+links[0])
    return dict(code=j['id'],key=j['key'],page=j['href'],issuerLocal=close,files=rows,
                listingHash=sha256(html.encode()).hexdigest())

def reconcile(j,folder):
    """Match issuer GUID filenames to the saved listing. Never infer authenticity."""
    if folder.is_symlink():raise ValueError('unsafe path')
    result=inventory(j,read_regular(folder/'listing.html').decode('utf-8-sig'))
    seen=set()
    for guid,row in result['files'].items():
        files=list(folder.glob(guid+'.*'))
        if not files:
            row['state']='missing'
            continue
        if len(files)!=1:raise ValueError('duplicate candidate')
        f=files[0]
        data=read_regular(f)
        h=sha256(data).hexdigest()
        if f.suffix!='.'+retrieve.format_of(data) or h in seen:raise ValueError('verify original')
        seen.add(h)
        row.update(state='check original',sha256=h)
    result.update(matched=len(seen),missing=len(result['files'])-len(seen),reviewRequired=True,
                  holds=['check current issuer page, deadline, marketplace and amendments'],release=False)
    return result

"""Exact public Texas ESBD listing. Media query strings stay in memory."""
from datetime import datetime
from html import unescape
from hashlib import sha256
import re,json

host='https://www.txsmartbuy.gov'
def accepts(j):
    return (j.get('type')=='screen' and j.get('feed')=='tx' and
        re.fullmatch(r'[a-zA-Z0-9_-]{2,70}',j.get('id','')) and
        j.get('href')==host+'/esbd/'+j['id'] and re.fullmatch('[a-f0-9]{24}',j.get('key','')))

def inventory(j,html):
    if not accepts(j) or len(html)>2400000:raise ValueError('check listing')
    def field(name):
        v,=re.findall(r'<strong>'+re.escape(name)+r': &nbsp;</strong><p>([^<]+)</p>',html)
        return unescape(v).strip()
    title=re.findall(r'<div class="esbd-result-title"><h4>([^<]+)</h4>',html)
    close=field('Response Due Date')+' '+field('Response Due Time')
    # Compare literal issuer wall times only. The listing does not
    # establish an offset, an extension, or permission to submit.
    local=datetime.strptime(close,'%m/%d/%Y %I:%M %p')
    status=field('Status')
    if (not title or unescape(title[0]).strip()!=j['label'] or field('Solicitation ID')!=j['id']
        or 'Texas agency '+field('Agency/Texas SmartBuy Member Number')!=j['buyer']
        or status not in ('Posted','Addendum Posted') or
        local.date().isoformat()!=j['due']
        or 'esbdTime' in j and j['esbdTime']!=local.strftime('%H:%M')):
        raise ValueError('verify Texas notice')
    refs=[]
    urls={}
    for href,label in re.findall(r'<a target="_blank" data-action="downloadURL" data-href="([^"]+)">([^<]+)</a>',html):
        path=unescape(href)
        m=re.fullmatch(r'/core/media/media\.nl\?id=([0-9]{1,15})&c=852252&h=[a-zA-Z0-9_-]{12,160}&_xt=\.(txt|pdf|xlsx|docx)',path)
        if not m or not label.strip().lower().endswith('.'+m[2]) or m[1] in urls:raise ValueError('check attachment')
        revised=bool(re.search('amend|addend|revised|extend',label,re.I))
        refs.append(dict(id=m[1],locator=j['href']+'#media-'+m[1],kind='amendment' if revised else 'attachment',
            revised=revised,extension=m[2],title=unescape(label.strip())))
        urls[m[1]]=host+path
    if not 1<=len(refs)<=24 or len(refs)!=html.count('data-action="downloadURL"') or len(refs)!=html.count('class="esbd-attachment-row "'):
        raise ValueError('verify attachment count')
    if status=='Addendum Posted' and not any(r['revised'] for r in refs):raise ValueError('check addenda')
    stamp=sha256(json.dumps([j['id'],title,status,close,field('Last Modified'),refs]).encode()).hexdigest()
    return dict(listingHash=stamp,issuerLocal=close,marketplace=j['href'],references=refs),urls

def notice(data):
    if len(data)>250000:raise ValueError('text too large')
    text=data.decode('utf-8-sig')
    if not text.strip() or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f]|<\s*[!?/a-zA-Z]|access denied|just a moment|sign in to continue',text,re.I):
        raise ValueError('verify notice')
    return text

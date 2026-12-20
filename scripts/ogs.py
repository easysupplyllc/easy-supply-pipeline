"""New York OGS centralized IFB inventory. No authentication or arbitrary redirects."""
import re
from hashlib import sha256
from html import unescape
from urllib.error import HTTPError
from urllib.parse import urljoin

origin='https://ogs.ny.gov'


def accepts(page,code):
    return bool(re.fullmatch('[0-9]{5}',code) and page==origin+'/procurement/biddocument/'+code+'BID')


def inventory(page,code,html):
    if not accepts(page,code) or not re.search(r'\bIFB\s+'+code+r'\b',html):
        raise ValueError('wrong IFB')
    count=re.search(r'total of [^<()]{1,50}\(([0-9]+)\) files',html,re.I)
    tables=re.findall(r'<table\b[^>]*>(.*?)</table>',html,re.S|re.I)
    if len(tables)!=1 or not count or not 1<=int(count[1])<=24:
        raise ValueError('verify inventory')
    rows=[]
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>',tables[0],re.S|re.I):
        refs=re.findall(r'<a\b[^>]*\bhref="([^"]+)"',row,re.I)
        path=re.fullmatch('/bid-'+code+r'-([a-z0-9-]{1,80})',refs[0]) if len(refs)==1 else None
        if not path or not re.search(r'<td>\s*(PDF|EXCEL|WORD)\s*</td>',row,re.I):
            raise ValueError('unverified file route')
        slug=path[1]
        if not re.fullmatch(r'(?:solicitation(?:-redlined|-update(?:-\d+)?)?|bidder-inquiries|appendix(?:-[a-z])?|attachment-\d{1,3}|(?:addendum|amendment)-\d{1,3})',slug):
            raise ValueError('unknown document role')
        role='amendment' if re.search('addend|amend|update|redline|inquiries',slug) else (
            'notice' if slug=='solicitation' else 'terms' if slug.startswith('appendix') else 'attachment')
        revised=role=='amendment' or bool(re.search('revised|revision|amendment|addendum',unescape(row),re.I))
        rows.append(dict(id=slug,kind=role,revised=revised,locator=origin+refs[0]))
    ids={r['id'] for r in rows}
    if len(ids)!=len(rows) or len(rows)!=int(count[1]) or 'solicitation' not in ids:
        raise ValueError('incomplete or duplicate inventory')
    return sorted(rows,key=lambda r:(r['kind']!='amendment',not r['revised']))


def read_file(url,code,get):
    if not re.fullmatch('[0-9]{5}',code) or not re.fullmatch(re.escape(origin+'/bid-'+code+'-')+'[a-z0-9-]{1,80}',url):
        raise ValueError('unverified alias')
    try:
        return get(url)
    except HTTPError as e:
        if e.code not in (301,302) or e.headers.get('Retry-After'):
            raise
        location=e.headers.get('Location','')
        # Only one public file hop. The file name must start with this bid
        # number or a five-digit procurement group and this bid number.
        if not re.fullmatch(r'(?:https://ogs\.ny\.gov)?/system/files/documents/20\d\d/(?:0[1-9]|1[0-2])/(?:\d{5})?'+
                            code+r'(?!\d)[A-Za-z0-9_-]*\.(?:pdf|xlsx|docx)',location,re.I):
            raise ValueError('unverified file redirect') from None
        return get(urljoin(origin,location))


def references(manifest,html):
    """Suggest reference rows for revisions.matrix. Leave status, controls and signoff unset."""
    rows=inventory(manifest['page'],manifest['code'],html)
    listing=sha256(html.encode()).hexdigest()
    if manifest.get('listingHash')!=listing:
        raise ValueError('listing changed')
    docs={d['sourceId']:d['sha256'] for d in manifest['documents']}
    if len(docs)!=len(manifest['documents']) or set(docs)!={r['id'] for r in rows}:
        raise ValueError('inventory mismatch')
    return dict(event=manifest['event'],code=manifest['code'],key=manifest['key'],page=manifest['page'],
                listingHash=listing,inventoryChecked=False,references=[dict(r,sha256=docs[r['id']]) for r in rows])

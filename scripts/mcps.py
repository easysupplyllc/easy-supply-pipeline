"""Validate an MCPS bid record and dated file inventory. Never follow the
marketplace reference. It requires a separate issuer and addenda check.
"""
from datetime import datetime
from hashlib import sha256
from html import unescape
from urllib.parse import quote
import re

site = 'https://procurement.montgomeryschoolsmd.org/Home/'
files = 'https://ww2.montgomeryschoolsmd.org/departments/procurement/uploads/'
market = 'https://emma.maryland.gov/page.aspx/en/bpm/process_manage/'


def accepts(page, code):
    return bool(re.fullmatch(re.escape(site)+r'Bid_Record/[1-9][0-9]{0,7}', page)
                and re.fullmatch(r'[0-9]{4}\.[0-9]{1,3}', code))


def one(pattern, text):
    found = re.findall(pattern, text, re.I | re.S)
    if len(found) != 1:
        raise ValueError('ambiguous listing')
    return found[0]


def inventory(page, code, due, html):
    if not accepts(page, code):
        raise ValueError('wrong origin or code')
    section = one(r'(<h3>\s*Bid/RFP Number:.*?</table>)', html)
    if one(r'<h3>\s*Bid/RFP Number:\s*([^<]+)</h3>', section).strip() != code:
        raise ValueError('wrong listing')
    if re.search(r'\b(?:withdrawn|cancelled|canceled|rescinded)\b', section, re.I):
        raise ValueError('verify status')
    hidden = one(r'id="hidDueDateTime"\s+value="([0-9/]+)"', section)
    date, clock = one(r'Due Date & Time</h4>\s*</td>\s*<td><p>\s*([0-9/]+)\s*&nbsp;\s*([0-9]{2}:[0-9]{2} [AP]M)\s*<br\s*/?>\s*</p>', section)
    close = datetime.strptime(date+' '+clock, '%m/%d/%Y %I:%M %p')
    if hidden != date or due != close.date().isoformat():
        raise ValueError('deadline conflict')
    number, label = one(r'href=["\']'+re.escape(market)+r'([0-9]{1,10})["\'][^>]*>\s*BPM([0-9]{1,10})\s*</a>', section)
    if int(number) != int(label) or not int(number):
        raise ValueError('marketplace mismatch')
    listing = one(r'<ul>\s*(.*?)\s*</ul>', section)
    rows = []
    for row in re.findall(r'<li>(.*?)</li>', listing, re.S | re.I):
        link = re.fullmatch(r'''\s*<a href=(["'])([^"'<>]+)\1\s+target=["']_blank["']>([^<>]+)</a>\s*&nbsp;([0-9/]+)\s*''', row)
        if not link:
            raise ValueError('unexpected attachment')
        name = unescape(link[3])
        if (not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 .,()_-]{0,139}\.(?:pdf|xlsx|docx)', name, re.I)
                or unescape(link[2]) != files+code+'/'+name):
            raise ValueError('unverified file path')
        posted = datetime.strptime(link[4], '%m/%d/%Y').date().isoformat()
        amendment = re.search('addend|amend|errat|questions and answers|clarification', name, re.I)
        revised = bool(amendment or re.search('updat|revis|replac|correct', name, re.I))
        kind = 'amendment' if amendment else 'terms' if re.search('condition|stip|appendix', name, re.I) else 'attachment'
        locator = files+code+'/'+quote(name)
        rows.append(dict(id='file-'+sha256(locator.lower().encode()).hexdigest(), kind=kind,
                         revised=revised, locator=locator, posted=posted))
    if (not 1 <= len(rows) <= 24 or len(set(r['id'] for r in rows)) != len(rows)
            or len(rows) != len(re.findall('<li\\b', listing, re.I))
            or len(rows) != html.count('/departments/procurement/uploads/')
            or len(rows) != len(re.findall(r'<a\b(?![^>]*href=["\']mailto:)', section, re.I))-1
            or re.sub(r'<li>.*?</li>', '', listing, flags=re.S | re.I).strip()):
        raise ValueError('verify complete inventory')
    rows.sort(key=lambda r:(r['kind']!='amendment', not r['revised']))
    return dict(listingHash=sha256(section.encode()).hexdigest(), issuerLocal=close.isoformat(timespec='minutes'),
                marketplace=market+number, references=rows)

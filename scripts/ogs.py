"""New York OGS centralized IFB inventory. No authentication or arbitrary redirects."""
import re
import json
from datetime import datetime
from hashlib import sha256
from html import unescape
from html.parser import HTMLParser
from urllib.error import HTTPError
from urllib.parse import urljoin

origin='https://ogs.ny.gov'


def accepts(page,code):
    return bool(re.fullmatch('[0-9]{5}',code) and page==origin+'/procurement/biddocument/'+code+'BID')


class FileLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs=[]
        self.formats=[]
        self.cells=[]
        self.cell=None

    def handle_starttag(self,tag,attrs):
        # A heading or merged cell can supply a second type or a date
        # applying to several files. There is no unique row binding.
        if tag=='th' or tag=='td' and any(k in ('colspan','rowspan') for k,_ in attrs):
            raise ValueError('review file table')
        if tag=='td':
            if self.cell is not None:
                raise ValueError('review nested file cell')
            self.cell=[]
            self.inline=True
        elif tag=='a':
            if self.cell is None:
                raise ValueError('review file cell')
            self.inline=False
            href=[v for k,v in attrs if k=='href']
            if len(href)!=1 or not href[0]:
                raise ValueError('ambiguous file route')
            self.refs.append(href[0])
        elif tag=='br' and self.cell is not None:
            self.cell.append('\n')
            self.inline=False
        elif tag not in ('span','strong','em','b','i','u'):
            self.inline=False

    def handle_data(self,data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self,tag):
        if tag=='td':
            if self.cell is None:
                raise ValueError('review orphan file cell')
            self.cells.append(' '.join(''.join(self.cell).split()))
            label=''.join(self.cell).strip().upper()
            formats=('PDF','EXCEL','WORD')
            if not self.inline and (''.join(label.splitlines()) in formats or
                                    any(part.strip() in formats for part in label.splitlines())):
                raise ValueError('review ambiguous format')
            if label in formats:
                self.formats.append(label)
            self.cell=None


class NoticeScope(HTMLParser):
    """Cross-check the literal main boundaries against parsed markup.
    A quoted marker, inactive parent or hidden timing fragment cannot
    establish the subject of a changed inventory.
    """
    # Do not accept rows a browser would move out of the table, or
    # a second cell or row that would implicitly close the first.
    children={'table':{'caption','colgroup','thead','tbody','tfoot','tr'},
              'thead':{'tr'},'tbody':{'tr'},'tfoot':{'tr'},'tr':{'td','th'},'colgroup':{'col'}}
    structural=set().union(*children.values())
    void=set('area base br col embed hr img input link meta param source track wbr'.split())

    def __init__(self,has_main):
        super().__init__()
        self.visible_scope=not has_main
        self.boundaries=[]
        self.hidden=[]
        self.stack=[]

    def handle_startendtag(self,tag,attrs):
        if tag not in self.void:
            raise ValueError('review issuer body')
        # Void elements never enter the nesting stack.
        self.handle_starttag(tag,attrs)

    def handle_starttag(self,tag,attrs):
        if tag=='main':
            self.boundaries.append(self.get_starttag_text())
            self.visible_scope=True
        # A browser may silently repair crossed elements or relocate
        # table content. Require explicit nesting in the notice itself.
        if self.visible_scope:
            # Row extraction below requires literal tag boundaries.
            # Reject quoted tag fragments instead of treating them as
            # extra rows, file aliases, or submission instructions.
            if any(c in self.get_starttag_text()[1:-1] for c in '<>'):
                raise ValueError('review issuer attributes')
            parent=self.stack[-1] if self.stack else None
            if ((parent in self.children or tag in self.structural) and
                    tag not in self.children.get(parent,())):
                raise ValueError('review issuer table structure')
            if tag=='a' and 'a' in self.stack:
                raise ValueError('review issuer anchor')
        if self.visible_scope and tag not in self.void:
            self.stack.append(tag)
        closed=tag in ('details','dialog') and 'open' not in dict(attrs)
        inactive=tag in ('textarea','noscript','title','iframe','select','datalist','xmp','noembed','plaintext')
        invisible=any(k in ('hidden','inert') or
                      k=='aria-hidden' and (v or '').strip().lower()!='false' or
                      k=='style' and re.search(r'(?:^|;)\s*(?:display\s*:\s*none|content-visibility\s*:\s*hidden|visibility\s*:\s*(?:hidden|collapse))\b',v or '',re.I)
                      for k,v in attrs)
        if tag not in self.void and (invisible or closed or inactive or self.hidden):
            self.hidden.append(tag)
        if self.visible_scope and self.hidden and tag in ('main','a','table','tr','td'):
            raise ValueError('review hidden issuer markup')

    def handle_data(self,data):
        if self.visible_scope and self.stack and self.stack[-1] in self.children and data.strip():
            raise ValueError('review displaced issuer table text')
        if self.visible_scope and self.hidden and data.strip():
            raise ValueError('review hidden issuer text')

    def handle_endtag(self,tag):
        if self.visible_scope and (not self.stack or self.stack.pop()!=tag):
            raise ValueError('review issuer nesting')
        if tag=='main':
            self.boundaries.append('</main>')
            self.visible_scope=False
        if self.hidden and self.hidden[-1]==tag:
            self.hidden.pop()


def markup_views(fragment):
    # Ambiguity checks only. A single separator cannot cover a word
    # split by emphasis immediately after a link, line break or paragraph.
    # Never derive a positive date or format from the extra readings.
    inline=r'</?(?:b|i|u|em|strong|span|small|mark|sup|sub)\b[^>]*>'
    for value in (re.sub('<[^>]*>',' ',fragment),
                  re.sub('<[^>]*>','',fragment),
                  re.sub('<[^>]*>',' ',re.sub(inline,'',fragment,flags=re.I))):
        yield ' '.join(unescape(value).split())
    # Comments can separate letters even when the surrounding breaks
    # separate words. Keep the ordinary reading first. These extra
    # readings can reject an ambiguity but never supply a missing field.
    joined=re.sub('<!--.*?-->','',fragment,flags=re.S)
    if joined!=fragment:
        yield ' '.join(unescape(re.sub('<[^>]*>',' ',joined)).split())
        yield ' '.join(unescape(re.sub('<[^>]*>',' ',re.sub(inline,'',joined,flags=re.I))).split())


def boundaries(fragment):
    # Unlike a global join or split, a tag may end the previous word
    # and a later tag may divide letters of the next. Preserve positions
    # for ambiguity checks only. Never extract a date or file from this.
    return unescape(re.sub('<[^>]*>',chr(0),fragment))


def possible_ifbs(fragment):
    pattern=(r'\bI\x00*F\x00*B[\s\x00]*(?:(?:No\.?|[#:])[\s\x00]*)?'
             r'([0-9](?:\x00*[0-9])*(?:\x00*[-./]\x00*\w+)*)')
    return [value.replace(chr(0),'') for value in re.findall(pattern,boundaries(fragment),re.I)]


def compact_table(fragment):
    # Indentation between markup is not an independent label boundary.
    # Only use this reading to reject conflicting inventory evidence.
    return re.sub(r'(?<=>)\s+(?=<)','',fragment)


UPDATE_LABEL=r'\b(?:R\x00*e\x00*v\x00*i\x00*s\x00*e\x00*d|N\x00*e\x00*w)[\s\x00]*:'
CAPTION_FORMAT=r'\b(?:P\x00*D\x00*F|W\x00*o\x00*r\x00*d|E\x00*x\x00*c\x00*e\x00*l)\b'


def caption_view(view,caption_letters=None,*,sequence=False,file_type=False):
    # A running page header may interrupt a label in copied tables.
    # Only bridge a tag-delimited continuation marker with a page
    # number. Never use this alternate reading to extract a field.
    # Keep the decoded offsets for the caption mask. Emphasis and
    # discretionary hyphens can split a header word, but never join
    # separate prose or stand in for a page number.
    def split_word(word):
        return r'[\x00\u00ad]{0,16}'.join(word)
    # Keep the four-digit cap across inline formatting. Never span
    # whitespace, a date separator or a separate string of digits.
    number=r'[\s\x00]{1,16}[0-9](?:[\x00\u00ad]{0,16}[0-9]){0,3}'
    page=split_word('Page')+number+r'(?:[\s\x00]{1,16}'+split_word('of')+number+')?'
    continued=split_word('Continued')
    edge=r'[\x00]{0,16}'
    marker=rf'(?:{continued}|\({edge}{continued}{edge}\))'
    gap=r'[\s\x00–—·:-]{1,16}'
    # Page footers and the next page's header can both survive a
    # table export. Require a page counter and an explicit marker.
    # A numeric date alone or a prose continuation stays visible.
    # An inline tag may interrupt a running date as well. Retain both
    # separators and digit limits. Do not consume spaces or use this
    # reading to infer the date of any file or solicitation.
    field=rf'[0-9](?:{edge}[0-9])?{edge}[-/]{edge}'
    stamp=rf'{field}{field}2{edge}0{edge}[0-9]{edge}[0-9]'
    separator=rf'{gap}(?:{stamp}{gap})?'
    heading=rf'(?:{page}{separator}{marker}(?:{separator}{page})?|{marker}{separator}{page})'
    # A repeated footer and header can run together inside one caption.
    # Keep the ordinary across-row reading limited to one heading so a
    # nearby caption never legitimizes a separate prose continuation.
    if caption_letters is None:
        repeats='{0,2}' if sequence else '?'
        heading=rf"{heading}(?:{separator}{heading}){repeats}"
    # Try a complete trailing date before a bare counter. Otherwise
    # a formatted separator can leave the month attached to the page
    # number and the rest of the header inside the interrupted word.
    header=rf'(?:{stamp}{gap})?(?:{heading}{gap}{stamp}|{heading})'
    def bridge(match):
        # A counter may start before the caption or finish beyond
        # the row groups. Require a header word inside a caption so
        # an isolated date cannot join unrelated outside paragraphs.
        if caption_letters is not None and caption_letters.find('1',match.start(),match.end())<0:
            return match.group()
        return ''
    # Across multiple boundaries the first running date or page number can end
    # at an intermediate tag. Only stop before a possible continuation
    # of Revised or New, so the rest of the header cannot hide the suffix.
    end=r'(?=\x00+[evisdw:])' if sequence else r'(?=\x00)'
    if sequence and file_type:
        # Stop only at a possible suffix of PDF, Word or Excel. Keep
        # this reading independent of the revision label check.
        end=r'(?=\x00+[dforxcel])'
    return re.sub(rf'(?<=\x00)\s*{header}\s*{end}',bridge,view,flags=re.I)



def update_labels(fragment):
    count=max(len(re.findall(r'\b(?:Revised|New)\s*:',text,re.I))
              for text in markup_views(fragment))
    return max(count,len(re.findall(UPDATE_LABEL,boundaries(fragment),re.I)))


def notice_body(html,code):
    """Require the notice and inventory to belong to one visible IFB."""
    def inactive(match):
        # Do not silently erase potential extra file aliases or a second
        # announcement. Such pages need an independent inventory review.
        fragment=match[0].removeprefix('<!--').removesuffix('-->')
        if possible_ifbs(fragment):
            raise ValueError('review inactive identifier')
        if update_labels(fragment):
            raise ValueError('review inactive document date')
        if re.search(r'/bid-'+code+r'-|\bIFB\s+\d+|<table\b|no later than|bid opening',
                     unescape(match[0]),re.I):
            raise ValueError('review inactive notice')
        # Hidden clock changes are not evidence of a clean inventory.
        # Only inspect the fragment for ambiguity, never use its date.
        for hidden in markup_views(fragment):
            if re.search(r'\bbid opening\b|\bno later than\b|\bsubmit completed responses\b|\b\d{1,2}:\d{2}\s*[ap]\.?m\b',hidden,re.I):
                raise ValueError('review inactive clock')
        # Preserve the position of the inactive region without its
        # contents, so markup_views can check both possible boundaries.
        return '<!---->'
    clean=re.sub(r'<!--.*?-->|<(script|style|template)\b[^>]*>.*?</\1\s*>',
                 inactive,html,flags=re.S|re.I)
    if re.search(r'<!--|</?(?:script|style|template)\b',clean.replace('<!---->',' '),re.I):
        raise ValueError('review issuer markup')
    tags=list(re.finditer(r'</?main(?=[\s>])[^<>]*>',clean,re.I))
    if len(tags)!=len(re.findall(r'</?main\b',clean,re.I)):
        raise ValueError('review issuer markup')
    scope=NoticeScope(bool(tags))
    scope.feed(clean)
    scope.close()
    if scope.stack or scope.boundaries!=[m[0] if i==0 else m[0].lower() for i,m in enumerate(tags)]:
        raise ValueError('review issuer boundaries')
    if tags:
        if len(tags)!=2 or tags[0][0].startswith('</') or tags[1][0].lower()!='</main>':
            raise ValueError('review issuer body')
        clean=clean[tags[0].start():tags[1].end()]
    if re.search(r'<[a-z][^<>]*\shidden(?=[\s=/>])',clean,re.I):
        raise ValueError('review hidden issuer markup')
    text,*alternatives=markup_views(clean)
    for phrase in ('bid opening','no later than','submit completed responses'):
        if any(other.lower().count(phrase)>text.lower().count(phrase) for other in alternatives):
            raise ValueError('review fragmented issuer instructions')
    identifiers=re.findall(r'\bIFB\s+([0-9][\w]*(?:[-./][\w]+)*)',text,re.I)
    if set(identifiers)!={code} or possible_ifbs(clean)!=identifiers:
        raise ValueError('wrong IFB')
    return clean,text


def submission(html,code):
    """A stated submission time is independent of the opening. No zone inference."""
    _,body=notice_body(html,code)
    return submission_dates(body,code)


def submission_dates(body,code):
    if not re.search(r'no later than|bid opening|submit completed responses',body,re.I):
        return None
    head=re.findall(r'\bIFB '+code+r' Bid Opening [–-] ([A-Za-z]+ \d{1,2}, 20\d\d)\b',body)
    deadlines=re.findall(r'submit completed responses no later than ([A-Za-z]+ \d{1,2}, 20\d\d) at ((?:[1-9]|1[012]):[0-5]\d) ([ap])\.m\. to:',body)
    if (len(head)!=1 or len(deadlines)!=1 or len(re.findall('no later than',body,re.I))!=1
            or len(re.findall('bid opening',body,re.I))!=1):
        raise ValueError('review submission instructions')
    date,clock,period=deadlines[0]
    def iso(value):
        return datetime.strptime(value,'%B %d, %Y').date().isoformat()
    return dict(opening=iso(head[0]),submissionLocal=iso(date)+' '+clock+' '+period.upper()+'M',zone=None)


def revision_date(row,cells):
    text=' '.join(unescape(re.sub('<[^>]*>',' ',row)).split())
    pattern=r'\((Revised|New): (\d\d-\d\d-20\d\d)\)'
    marks=re.findall(pattern,text,re.I)
    # A flattened row can manufacture a complete stamp from two
    # unrelated cells. Require the same date in one parsed cell.
    local=[m for cell in cells for m in re.findall(pattern,cell,re.I)]
    if marks!=local or len(marks)!=update_labels(row) or len(marks)>1:
        raise ValueError('review document date')
    if marks:
        label,value=marks[0]
        return dict(action=label.lower(),date=datetime.strptime(value,'%m-%d-%Y').date().isoformat())


def source_id(slug):
    return isinstance(slug,str) and slug.isascii() and bool(re.fullmatch(r'(?:solicitation(?:-redlined|-update(?:-\d+)?)?|bidder-inquiries|appendix(?:-[a-z])?|attachment-\d{1,3}|(?:addendum|amendment)-\d{1,3})',slug))


def source_role(slug):
    if not source_id(slug):
        raise ValueError('unknown document role')
    if re.search('addend|amend|update|redline|inquiries',slug):
        return 'amendment'
    if slug=='solicitation':
        return 'notice'
    return 'terms' if slug.startswith('appendix') else 'attachment'


def inventory_digest(rows):
    # Bind only the public inventory, before bytes or human signoff.
    # Missing issuer dates differ from null and from a changed date.
    public=[{k:r[k] for k in ('id','kind','extension','locator','revised','issuerUpdate') if k in r}
            for r in rows]
    return sha256(json.dumps(public,sort_keys=True,allow_nan=False).encode()).hexdigest()


def inventory_order(row):
    # The live reader always visits amendments first, then revised
    # documents. Preserve the issuer order within each priority.
    return row['kind']!='amendment',not row['revised']


def check_snapshot(stop):
    if 'observedRows' not in stop and 'inventoryDigest' not in stop:
        return  # Legacy stop. A live inventory comparison is still required.
    try:
        rows=stop['observedRows']
        ids=[r['id'] for r in rows]
        if (not isinstance(rows,list) or not 1<=len(rows)<=24 or len(set(ids))!=len(ids)
                or 'solicitation' not in ids or stop.get('sourceIds',ids)!=ids
                or sorted(rows,key=inventory_order)!=rows
                or inventory_digest(rows)!=stop['inventoryDigest'] or len(stop['documents'])>len(rows)):
            raise ValueError()
        for n,r in enumerate(rows,1):
            role=source_role(r['id'])
            if (r['kind']!=role or type(r['revised']) is not bool or
                    r['locator']!=origin+'/bid-'+stop['code']+'-'+r['id'] or
                    r['extension'] not in ('pdf','xlsx','docx') or
                    not r['revised'] and (role=='amendment' or 'issuerUpdate' in r)):
                raise ValueError()
            if 'issuerUpdate' in r:
                stamp=r['issuerUpdate']
                if (stamp['action'] not in ('new','revised') or
                        datetime.strptime(stamp['date'],'%Y-%m-%d').date().isoformat()!=stamp['date']):
                    raise ValueError()
            if n<=len(stop['documents']) and not matches_document(
                    stop['code'],r,n,stop['documents'][n-1],stop['page']):
                raise ValueError()
    except (KeyError,TypeError,ValueError,AttributeError) as exc:
        raise ValueError('verify archived inventory') from exc


def matches_document(code,row,number,doc,page):
    # The alias determines the role independently of any cached label.
    role=source_role(row['id'])
    return (row['kind']==role and type(row['revised']) is bool
            and (row['revised'] or (role!='amendment' and 'issuerUpdate' not in row))
            and row['locator']==origin+'/bid-'+code+'-'+row['id']
            and row['extension'] in ('pdf','xlsx','docx')
            and doc['file']==doc['sha256']+'.'+row['extension']
            and doc['url']==page and doc['sourceId']==row['id']
            and doc['label']==('Revision reference ' if row['revised'] else 'Document ')+str(number))


def listed_files(page,code,html):
    if not accepts(page,code) or not re.search(r'\bIFB\s+'+code+r'\b',html):
        raise ValueError('wrong IFB')
    section,body=notice_body(html,code)
    submission_dates(body,code)
    counts=re.findall(r'total of [^<()]{1,50}\(([0-9]+)\) files',html,re.I)
    tables=re.findall(r'<table\b[^>]*>(.*?)</table>',html,re.S|re.I)
    if (len(tables)!=1 or len(counts)!=1 or not 1<=int(counts[0])<=24
            or len(re.findall(r'<table\b',html,re.I))!=1
            or len(re.findall(r'</table>',html,re.I))!=1
            or not re.search(r'<table\b[^>]*>.*?</table>',section,re.S|re.I)
            or not re.search(r'total of [^<()]{1,50}\([0-9]+\) files',section,re.I)):
        raise ValueError('verify inventory')
    # A new alias outside the declared table can be an uncounted supplement.
    outside=re.sub(r'<tr\b[^>]*>.*?</tr>','',tables[0],flags=re.S|re.I)
    if re.search(r'(?<![a-z0-9_-])bid-'+code+'-',unescape(html.replace(tables[0],'',1)),re.I) or re.search(r'<a\b',outside,re.I):
        raise ValueError('unlisted bid link')
    # A stamp can straddle the inventory or a caption and its rows.
    # Replace each row with a neutral boundary. Also check across
    # indented captions and row groups, leaving unrelated prose intact.
    unassigned=re.sub(r'<tr\b[^>]*>.*?</tr>','<!---->',section,flags=re.S|re.I)
    compact=re.sub(r'<table\b[^>]*>.*?</table>',lambda m:compact_table(m[0]),unassigned,flags=re.S|re.I)
    if update_labels(unassigned) or compact!=unassigned and update_labels(compact):
        raise ValueError('review unassigned document date')
    # A continued caption can start or finish a stamp on the other
    # side of a row group. Keep its opening and closing boundaries
    # while removing only headers anchored in caption text.
    # Never pass decoded text back through the markup parser.
    parts=re.split(r'(<caption\b[^>]*>.*?</caption\s*>)',compact,flags=re.S|re.I)
    if len(parts)>1:
        views=[boundaries(part) for part in parts]
        joined=''.join(caption_view(view) if i%2 else view for i,view in enumerate(views))
        # A run of row groups represents one boundary, regardless
        # of file count. Keep the ordinary reading above. Positions
        # in this mask refer only to this alternate decoded view.
        views=[re.sub(r'\x00+',chr(0),view) for view in views]
        mask=''.join(''.join('1' if c.isalpha() else '0' for c in view) if i%2 else '0'*len(view)
                     for i,view in enumerate(views))
        across=caption_view(''.join(views),mask)
        if re.search(UPDATE_LABEL,joined,re.I) or re.search(UPDATE_LABEL,across,re.I):
            raise ValueError('review unassigned document date')
        # A footer and the next header can also split *inside* either
        # counter. Check adjacent captions alone so an outside heading
        # or prose date cannot supply a missing part of the pair.
        # A third running heading can itself be split across files.
        # Extend by at most four boundaries from each caption. Keep the
        # same three-heading limit, and stop at any intervening prose.
        for i in range(1,len(views)-2,2):
            window=views[i]
            for j in range(i+2,min(i+10,len(views)),2):
                if views[j-1].strip('\x00 \r\n\t'):
                    break
                window+='\x00'+views[j]
                continued=caption_view(window,sequence=j>i+2)
                # A file type can straddle a row boundary just like a
                # revision. Only adjacent captions can supply fragments.
                # Never take a type from the surrounding notice or use
                # this reading to assign a format to either document.
                if re.search(UPDATE_LABEL,continued,re.I):
                    raise ValueError('review unassigned document date')
                formats=continued if j==i+2 else caption_view(window,sequence=True,file_type=True)
                if re.search(CAPTION_FORMAT,window,re.I) or re.search(CAPTION_FORMAT,formats,re.I):
                    raise ValueError('review file caption')
    # A format in a table caption cannot establish a per-file type.
    # Keep ordinary captions, including nested inline descriptions.
    for caption in re.findall(r'<caption\b[^>]*>(.*?)</caption\s*>',outside,re.S|re.I):
        caption=re.sub('<!--.*?-->','',caption,flags=re.S)
        # A break may separate words at one position and letters at
        # another. Neither global joining nor splitting covers both.
        view=boundaries(compact_table(caption))
        continued=caption_view(view)
        if (re.search(CAPTION_FORMAT,view,re.I)
                or re.search(CAPTION_FORMAT,continued,re.I)
                or re.search(UPDATE_LABEL,continued,re.I)):
            raise ValueError('review file caption')
        for text in markup_views(caption):
            if re.search(r'\b(?:PDF|Word|Excel)\b',text,re.I):
                raise ValueError('review file caption')
    rows=[]
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>',tables[0],re.S|re.I):
        links=FileLinks()
        links.feed(row)
        links.close()
        refs=links.refs
        if links.cell is not None:
            raise ValueError('review unclosed file cell')
        formats=links.formats
        path=re.fullmatch('/bid-'+code+r'-([a-z0-9-]{1,80})',refs[0]) if len(refs)==1 else None
        if not path or len(formats)!=1:
            raise ValueError('unverified file route')
        slug=path[1]
        role=source_role(slug)
        stamp=revision_date(row,links.cells)
        revised=stamp is not None or role=='amendment' or bool(re.search('revised|revision|amendment|addendum',unescape(row),re.I))
        extension={'PDF':'pdf','EXCEL':'xlsx','WORD':'docx'}[formats[0].upper()]
        rows.append(dict(id=slug,kind=role,extension=extension,revised=revised,locator=origin+refs[0]))
        if stamp:
            rows[-1]['issuerUpdate']=stamp
    ids={r['id'] for r in rows}
    if len(ids)!=len(rows) or len(rows)!=int(counts[0]) or 'solicitation' not in ids:
        raise ValueError('incomplete or duplicate inventory')
    return rows


def inventory(page,code,html):
    return sorted(listed_files(page,code,html),key=inventory_order)


def listing_changes(page,code,initial,listed,final):
    """Failed final check only. Compare displayed dates without inferring a zone.

    An unreadable notice does not prove a document loss or a new cutoff.
    Keep malformed inventories opaque, even if the header alone parses.
    """
    try:
        observed=final.decode('utf8')
    except UnicodeDecodeError:
        return {}
    if not accepts(page,code) or not re.search(r'\bIFB\s+'+code+r'\b',observed):
        return {}
    before=submission(initial,code)
    try:
        _,body=notice_body(observed,code)
    except ValueError:
        return {}
    try:
        after=submission_dates(body,code)
    except ValueError:
        return dict(issuerDates='unreadable')
    try:
        rows=listed_files(page,code,observed)
    except ValueError:
        return {}
    status=('unchanged' if before==after else 'removed' if after is None else
            'added' if before is None else 'changed')
    def changed(field):
        return (before or {}).get(field)!=(after or {}).get(field)
    return dict(inventory_changes(listed,rows),issuerDates=status,
                openingChanged=changed('opening'),submissionChanged=changed('submissionLocal'))


def inventory_changes(initial,observed):
    """Compare only validated issuances. Preserve order independently
    of the amendment-first retrieval policy and ignore shifts caused
    solely by inserting or dropping a file."""
    first={r['id']:r for r in initial}
    last={r['id']:r for r in observed}
    missing=first.keys()-last.keys()
    added=last.keys()-first.keys()
    common=first.keys()&last.keys()
    def order(rows):
        return [r['id'] for r in rows if r['id'] in common]
    def stamp(k,field):
        return first[k].get('issuerUpdate',{}).get(field)!=last[k].get('issuerUpdate',{}).get(field)
    before=sorted(initial,key=inventory_order)
    after=sorted(observed,key=inventory_order)
    return dict(observedInventoryDigest=inventory_digest(after),
                listingOrderChanged=order(initial)!=order(observed),
                retrievalOrderChanged=order(before)!=order(after),
                missing=len(missing),added=len(added),
                addedSupplements=sum(last[k]['kind']=='amendment' for k in added),
                missingSupplements=sum(first[k]['kind']=='amendment' for k in missing),
                changedUpdates=sum(first[k].get('issuerUpdate')!=last[k].get('issuerUpdate') for k in common),
                changedDates=sum(stamp(k,'date') for k in common),
                changedActions=sum(stamp(k,'action') for k in common),
                changedFormats=sum(first[k]['extension']!=last[k]['extension'] for k in common),
                changed=sum(first[k]!=last[k] for k in common))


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
                listingHash=listing,inventoryChecked=False,deadlineChecked=False,supplementsChecked=False,
                issuerDates=submission(html,manifest['code']),references=[dict(r,sha256=docs[r['id']]) for r in rows])

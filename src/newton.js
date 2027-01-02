const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
// Newton groups by posting year. The most recent closing can be in the
// following year. A year in a project name or scope is never its deadline.
export function newton(page,day,clean,today,date,section){
 const content=section(page,'<div id="main-content" class="main-container clearfix"><h1 class=\'oc-page-title \'>Requests for Proposals/Bids</h1>',
  '</div>'.repeat(7)+'<div class="back-to-top-container text-center">')
 const years=content.split('<h2>')
 const notice=years.shift()
 check(/^<p>Parties interested in bidding on City projects should contact the Engineering Office [^<>]+ to be added to the bidders list\.[^<>]*<\/p>$/.test(notice)&&
  !/cancel|withdraw|suspend|closed|postpon|extend|addend|amend|reject|rescind|draft|&#/i.test(notice))
 const out=[],seen=new Map(),files=new Set()
 let previous=Infinity
 for(const group of years){
  const rows=group.split('<h3>'),header=/^(20\d\d)<\/h2>(?:<\/div>)?$/.exec(rows.shift())
  check(header&&+header[1]<previous&&rows.length&&rows.length<=120)
  previous=+header[1]
  if(previous<+today.slice(0,4)-1)continue
  for(const raw of rows){
   const parts=raw.split('<p>')
   check(parts.length===4&&parts[0].endsWith('</h3>')&&parts.slice(1).every(x=>x.endsWith('</p>')))
   const [title,work,closes,link]=parts
   const stamp=/^Closes: *([1-9]|1[012])(?::([0-5]\d))? ([ap])\.m\. (?:on )?([A-Z][a-z]+\.?) (\d\d?), (20\d\d)$/.exec(clean(closes))
   check(stamp&&!/<(?!\/?strong(?: data-olk-copy-source="MessageBody")?>|\/p>)/.test(closes))
   const month=months.find(x=>x===stamp[4]||x.slice(0,3)+'.'===stamp[4]||x==='September'&&stamp[4]==='Sept.')
   const due=date(month+' '+stamp[5]+', '+stamp[6],day)
   check(month&&+stamp[6]>=previous&&+stamp[6]<=previous+1)
   if(due<today)continue
   const file=/^<a (?:title="[^"<>]+" )?href="\/files\/assets\/newtonkansas\/v\/[1-9]\d?\/public-works\/documents\/requests-for-bids\/([\w-]{3,140})\.pdf" (?:target="_blank" )?class="document ext-pdf"><i aria-hidden="true"><\/i>([^<>]+)<span class="file-info">\(PDF,&nbsp;[\d.]+[KM]B\)<\/span><\/a><\/p>$/.exec(link)
   const label=clean(title)
   check(file&&/^(?:[^<>]+|<strong>[^<>]+<\/strong>)<\/h3>$/.test(title)&&
    /^<strong>Work:(?:&nbsp;)?<\/strong>[^<>]+<\/p>$/.test(work)&&
    label.toLowerCase()===clean(file[2]).toLowerCase()&&
    !/cancel|withdraw|suspend|closed|postpon|extend|addend|amend|reject|rescind|draft|supersed|&#|[\u202a-\u202e\u2066-\u2069]/i.test(raw))
   // No solicitation numbers. Key by local heading so file replacements
   // and revised deadlines renew the same notice instead of creating two.
   let h=0
   for(const c of label.toLowerCase())h=(Math.imul(h,31)+c.charCodeAt(0))>>>0
   const id='NKS-'+h.toString(36).toUpperCase()
   if(seen.has(id)){check(seen.get(id)===raw);continue}
   seen.set(id,raw)
   const slug=file[1].toLowerCase()
   check(!files.has(slug))
   files.add(slug)
   const revision=stamp[1]+':'+(stamp[2]||'00')+' '+stamp[3].toUpperCase()+'M'
   out.push({id,label,due,revision,close:'Closes '+revision,summary:notice+raw})
  }
 }
 return out
}

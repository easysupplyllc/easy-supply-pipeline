// Only the county Purchasing table. Do not fetch documents, registration
// or construction notices. A listed time is not a verified receipt clock.
export const sedgwick={
 key:'county20173',name:'Sedgwick County, KS · Purchasing',state:'KS',
 url:'https://www.sedgwickcounty.org/finance/purchasing/current-bids-and-proposals/',
 format:'sedgwickKs',limited:true,fips:'20173'
}
export function sedgwickCode(b){
 if(Object.keys(sedgwick).every(k=>b[k]===sedgwick[k]))return b.fips
}
// Classify only the failed invariant. Never expose a cell or a document URL.
const checks=new Set(['scope','page identity','table','count','row','clock','calendar',
 'duplicate','date window','identifier','notice text','documents','pre-bid'])
export const sedgwickReason=value=>checks.has(value)?value:'unclassified'
export class SedgwickLayout extends Error{
 constructor(reason){
  super('layout')
  this.check=sedgwickReason(reason)
 }
}
function check(reason,ok){if(!ok)throw new SedgwickLayout(reason)}
const header='<caption>Upcoming Requests</caption><thead><tr><th class="text-right">RFB/RFP</th>'+
 '<th class="text-nowrap">Due Date</th><th>Description</th><th>Documents</th><th>Pre-bid Conference</th></tr></thead><tbody>'
function local(s){
 const m=/^(\d{1,2})\/(\d{1,2})\/(20\d\d) (1[0-2]|[1-9]):([0-5]\d):00 (AM|PM)$/.exec(s)
 check('clock',m)
 const [,month,day,year,hour,minute,period]=m
 const d=new Date(Date.UTC(+year,+month-1,+day))
 check('calendar',+month>0&&+day>0&&d.getUTCMonth()===+month-1)
 return [d.toISOString().slice(0,10),hour+':'+minute+' '+period+' CT']
}
export function sedgwickKs(b,html,add,at){
 check('scope',sedgwickCode(b)&&html.length<=400000)
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check('page identity',s.endsWith('</html>')&&!/<(?:base|template)\b|rel="next"/i.test(s)&&
  s.includes('<title>Current Bids and Proposals | Sedgwick County, Kansas</title>')&&
  s.includes('<meta name="pageID" content="52723"/>')&&
  s.includes('<h1 role="heading" id="PageTitle">Current Bids and Proposals</h1>')&&
  s.includes('ALL TIMES LISTED ARE CENTRAL TIME (C.T.).')&&s.split('<table').length===2&&
  s.split('</table>').length===2&&s.split('aria-label="Results pages"').length===2)
 const parts=s.split('<table class="table table-striped">'+header)
 check('table',parts.length===2)
 const [body,end]=parts[1].split('</tbody></table></div>')
 const count=end?.match(/^<nav [^>]*aria-label="Results pages"><span [^>]+> (\d+) Requests? <\/span><\/nav>/)
 const rows=body.split('<tr>')
 check('count',count&&rows.shift()===''&&rows.length>0&&rows.length<=50&&rows.length===+count[1])
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const seen=new Set(),media=new Set(),out=[]
 for(const row of rows){
  // Purchasing also publishes _adapdf.pdf. Keep the literal path so a
  // replacement invalidates the review even when the number is unchanged.
  const m=/^<td class="text-right"><a href="(\/media\/([1-9]\d{0,8})\/(\d\d-\d{4})_ada(?:pdf\.pdf|\.(?:pdf|docx)))" target="_blank">\3<\/a><\/td><td class="text-nowrap">([^<>]+)<\/td><td>([^<>]+)<\/td><td class="p-0">((?:(?!<\/td>).)*)<\/td><td>(.*)<\/td><\/tr>$/.exec(row)
  check('row',m)
  const [,path,number,id,stamp,title,docs,conference]=m
  // The county leaves a withdrawn request on the upcoming grid. Still
  // validate its identity, dates and files, including duplicate checks.
  const cancelled=conference.trim()==='This bid has been cancelled.'
  check('pre-bid',!conference||cancelled)
  const [due,close]=local(stamp.trim())
  const label=title.trim().replaceAll('&amp;','&')
  check('duplicate',!seen.has(id)&&!media.has(number))
  check('date window',due>=today&&Date.parse(due)-Date.parse(today)<=180*86400000)
  check('identifier',[today.slice(2,4),String(+today.slice(0,4)-1).slice(2)].includes(id.slice(0,2)))
  check('notice text',/^[A-Za-z0-9][A-Za-z0-9 .,:#&()'/-]{3,140}$/.test(label)&&
   !/https?|www\.|ignore |instructions|prompt|cancel|withdraw|postpon|award|addend|amend|^RFI\b|sole source|school|township|city of|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(label))
  // Require the same primary in both cells. An extra link, pre-bid
  // requirement or new document type must be reviewed before promotion.
  // Some document labels contain a trailing space in both occurrences.
  // Compare the complete link and accessible name as one pair.
  const kind=['RFB','RFP'].find(k=>[k,k+' '].some(text=>docs==='<ul class="list-group list-group-flush my-0"><li class="list-group-item bg-transparent">'+
   '<a href="'+path+'" target="_blank" aria-label="'+k+' for request '+id+'">'+text+'</a></li></ul>'))
  check('documents',kind)
  seen.add(id)
  media.add(number)
  if(!cancelled)out.push([id,label,due,path,b.name,null,kind+' '+close+' '+path,close])
 }
 for(const row of out)add(...row)
}

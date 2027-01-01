// The open table loads a public CSV. Link the table, never an individual
// download that might be an amendment without the original solicitation.
const site='https://oklahoma.gov/odot/business-center/procurement/solicitations/open.html'
const feed='https://oklahoma.gov/content/dam/ok/en/odot/procurement/csv-page-files/procurement-open.csv'
const header='Solicitation No.,Name / Description,Close Date,Bid Documents,Status:'
const check=ok=>{if(!ok)throw Error('layout')}

// One physical line per record. Quoted fields escape quotes by doubling.
// Reject partial exports, unexpected columns and embedded line breaks.
function fields(line){
 const field=/(?:"((?:[^"]|"")*)"|([^",]*)),/y
 const values=[]
 let offset=0
 for(let i=0;i<5;i++){
  const match=field.exec(line+',')
  check(match)
  values.push(match[2]??match[1].replaceAll('""','"'))
  offset=field.lastIndex
 }
 check(offset===line.length+1)
 return values
}
export function okdot(b,text,add,at,day,publishable,summaries){
 check(b.key==='okdot'&&b.url===feed&&b.site===site&&b.name==='Oklahoma Department of Transportation'&&
  b.state==='OK'&&b.limited===true&&!b.fips)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const lines=text.split(/\r?\n/)
 check(lines.shift()===header&&lines.pop()===''&&lines.length>0&&lines.length<=200)
 const seen=new Set()
 for(const line of lines){
  check(line.length<=8000&&/^[ -~]+$/.test(line))
  const [id,title,deadline,documents,status]=fields(line)
  check(/^\d\d-[A-Z]{2}-\d{4}$/.test(id)&&!seen.has(id)&&status==='OPEN')
  seen.add(id)
  const clock=/^\d{1,2}\/\d{1,2}\/20\d\d ((?:0?[1-9]|1[012]):[0-5]\d [AP]M)$/.exec(deadline)
  const due=day(deadline)
  check(clock&&due&&Date.parse(due)-Date.parse(today)<=366*86400000)
  const label=title.replace(/ @ (?=[0-9])/g,' at ')
  check(label.length<=145&&publishable(label)&&/^[A-Za-z0-9][A-Za-z0-9 .,:#&()"'/-]+$/.test(label)&&
   !/  | $|&\w+;|cancel|postpon|award|withdraw|closed|suspend|\bRFI\b/i.test(label))
  const links=documents.split(/<br\s*\/?>/i)
  for(const link of links){
   const doc=/^<a alt="PDF Download of ([^"<>]+)" href="\/content\/dam\/ok\/en\/odot\/procurement\/open\/([A-Za-z0-9_. -]+\.pdf)">([^<>]+)<\/a>$/.exec(link.trim())
   check(doc&&doc.slice(1).every(v=>v.startsWith(id)&&!/^\d/.test(v.slice(id.length)))&&
    !/cancel|postpon|award|withdraw|closed|suspend|\.\./i.test(link))
  }
  if(due<today)continue
  const rev=/amend|addend/i.test(documents)?'Amendment':''
  summaries?.set(id,JSON.stringify([title,deadline,documents]))
  add(id,label,due,site,b.name,null,rev,clock[1])
 }
}

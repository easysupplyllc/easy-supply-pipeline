// Westchester Contract Opportunities only. The numeric posting is an
// internal listing reference, not a solicitation number. Keep the county
// board as the public link and never invoke a download handler.
export const westchesterUrl='https://rfp.westchestergov.com/rfp/rfps'
export function westchesterCode(b){
 if(b.key==='county36119'&&b.fips==='36119'&&b.state==='NY'&&b.format==='westchesterNy'&&
    b.name==='Westchester County, NY · Contract Opportunities'&&b.url===westchesterUrl&&b.limited===true)return b.fips
}
// Only fixed stage names may leave the parser, never the failed value.
const checks=new Set(['clock','calendar','row structure','posting','notice text','field',
 'label length','status wording','agency wording','contact text','entity encoding',
 'due label','due window','clarification','file binding','file revision','files',
 'scope','page identity','page structure','table','count','duplicate'])
export const westchesterReason=value=>checks.has(value)?value:'unclassified'
export class WestchesterLayout extends Error{
 constructor(reason){
  super('layout')
  this.check=westchesterReason(reason)
 }
}
function check(reason,ok){if(!ok)throw new WestchesterLayout(reason)}
function stamp(s){
 const m=/^([A-Z][a-z]{2}) (\d\d), (20\d\d) ([1-9]|1[0-2]):([0-5]\d):([0-5]\d) ([AP]M)$/.exec(s)
 check('clock',m)
 const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(m[1])
 const d=new Date(Date.UTC(+m[3],month,+m[2],+m[4]%12+(m[7]==='PM'?12:0),+m[5],+m[6]))
 check('calendar',month>=0&&d.getUTCMonth()===month)
 return d.toISOString().slice(0,19)
}
const header='<table id="recordTable" class="display table w-100"> <caption class="visually-hidden"> Active contract postings listed by due date </caption> <thead class="thead text-center text-white"> <tr> <th scope="col">Contract Postings Listed by Due Date</th> </tr> </thead> <tbody> '
const end=' </tbody> </table>'
const tail=' </div> <div class="clear"></div> <br/> </div> </td> </tr>'
const intro=/^<tr> <td style="padding: 15px; border-radius:5px;"> <input type="hidden" value="([1-9]\d{4})"\/> <span style="padding-bottom: 15px;"> <span class="col-sm-12" style="padding: 0"> <strong>REQUEST FOR (PROPOSAL|QUOTATION) : ([^<>]{3,850})<\/strong> <\/span> <\/span> <div class="clear"><\/div> <br\/> <div class="col-sm-12 rfps-span">([^<>]{3,1200})<\/div> <div class="clear"><\/div> <br\/> <div> <div class="col-sm-12" id="row-container">$/
function posting(row,today){
 check('row structure',row.endsWith(tail))
 const [head,...parts]=row.slice(0,-tail.length).split(' <div class="form-row"> ')
 const m=intro.exec(head)
 check('posting',m&&parts.length>=2&&parts.length<=26)
 const [,id,kind,title,summary]=m
 // Normalize layout padding only. The complete decoded wording
 // must fit the 170-character register, including the last word.
 const label=title.replaceAll('&amp;','&').trim()
 const text=title+' '+summary
 check('label length',label.length>=3&&label.length<=170&&!/\S{146}/.test(label))
 // Do not let downstream HTML normalization decode a second entity.
 check('entity encoding',!/&(?:amp|nbsp|quot|#\d+);/i.test(label))
 check('status wording',!/cancel|withdraw|closed|postpon|award|sole source/i.test(text))
 check('agency wording',!/school district|city of/i.test(text))
 check('contact text',!/@|https?:|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(text))
 check('entity encoding',!/&(?!amp;)/i.test(text))
 check('notice text',!/ignore |instructions|prompt/i.test(text))
 let due,question
 const files=new Set()
 for(const [i,part] of parts.entries()){
  const field=/^<div class="col-sm-4">(.+)<\/div> <div class="col-sm-5">([^<>]{1,40})<\/div> <\/div>$/.exec(part)
  check('field',field)
  const value=stamp(field[2])
  if(!i){
   check('due label',field[1]==='<strong>Due Date:</strong>')
   due=value
   check('due window',due.slice(0,10)>=today&&Date.parse(due.slice(0,10))-Date.parse(today)<=366*86400000)
  }else if(i===1&&field[1]==='<strong>Clarification Date:</strong>'){
   check('clarification',value<=due)
   question=value
  }else{
   const f=/^ <button type="button" class="download-btn" onclick="downloadFile\(this\)" data-id="(\d{5}_[\w-]{1,160}_(20\d\d\.\d\d\.\d\d\.\d\d\.\d\d\.\d\d)\.pdf)" data-contextPath="\/rfp" aria-label="([^"<>]{1,140}) PDF, download">\3<\/button> $/.exec(field[1])
   check('file binding',f&&f[1].startsWith(id+'_')&&!files.has(f[1]))
   check('file revision',value<=due&&value.slice(0,10)<=today&&
    value.replace(/[-T:]/g,'.')===f[2]&&!/cancel|withdraw|postpon|@|https?:|ignore |prompt/i.test(f[1]+f[3]))
   files.add(f[1])
  }
 }
 check('files',files.size)
 return {id,title:label,due:due.slice(0,10),rev:JSON.stringify([kind,due,question,[...files].sort()])}
}
export function westchesterNy(b,html,add,today){
 check('scope',westchesterCode(b))
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check('page identity',s.endsWith('</html>')&&s.includes('<title>RFP - View Contract Opportunities</title>')&&
  s.includes('alt="Westchester County Logo"')&&s.includes('<base href="/rfp/">')&&s.split(/<base\b/i).length===2&&
  s.includes('Below are all the active contract opportunities available at this time.'))
 check('page structure',!/pagination|rel="next"|<template\b/i.test(s)&&s.split(/<\/?table\b/i).length===3)
 const table=s.match(/<table\b.*?<\/table>/)?.[0]
 check('table',table?.startsWith(header)&&table.endsWith(end))
 const rows=table.slice(header.length,-end.length).split(/ (?=<tr>)/)
 check('count',rows.length<=100&&s.split(/<tr\b/i).length===rows.length+2)
 const postings=rows.map(r=>posting(r,today))
 check('duplicate',new Set(postings.map(r=>r.id)).size===rows.length)
 for(const r of postings)add('Posting '+r.id,r.title,r.due,b.url,b.name,null,r.rev)
}

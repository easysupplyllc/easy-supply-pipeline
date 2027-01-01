import {sandpoint,sandpointUrl} from './sandpoint.js'
import {fargo,fargoUrl} from './fargo.js'
// Public listing snapshots only. Discard contact cells. The Boston route
// opens a public notice, Manchester links back to the shared HTML table.
import {meridian,meridianUrl} from './meridian.js'
const cities={
 sandpoint:['ID','City of Sandpoint, ID',sandpointUrl,sandpoint,'America/Los_Angeles'],
 fargond:['ND','City of Fargo, ND',fargoUrl,fargo,'America/Chicago'],
 meridianmi:['MI','Meridian Township, MI',meridianUrl,meridian],
 boston:['MA','City of Boston','https://www.boston.gov/bid-listings',boston],
 mht:['NH','City of Manchester, NH','https://www.manchesternh.gov/Departments/Purchasing/Bid-Opportunities-and-Results/dDefault',manchester]
}
const check=ok=>{if(!ok)throw Error('layout')}
function boston(page,day,clean){
 const [head,...cards]=page.split('<div class="views-row">')
 check(head.includes('<title>Bids and RFPs | Boston.gov</title>')&&
  head.includes('<link rel="canonical" href="'+cities.boston[2]+'" />')&&page.split('rel="canonical"').length===2&&
  head.includes('id="views-exposed-form-bids-rfps-landing"')&&head.includes('<h1>Bids and RFPs</h1>')&&
  cards.length>0&&cards.length<=10&&page.split('class="g g--m0 n-li"').length===cards.length+1)
 const pager=page.split('<nav class="pager"')
 check(pager.length===1||pager.length===2&&cards.length===10&&
  /<a href="\?page=0" class="[^"]+" title="Current page">1<\/a>/.test(pager[1])&&pager[1].includes('href="?page=1"'))
 function stamp(value){
  const m=/^(\d\d\/\d\d\/20\d\d) - ((?:1[012]|[1-9]):[0-5]\d[ap]m)$/.exec(value.trim())
  check(m&&day(m[1]))
  return [day(m[1]),m[2]]
 }
 return cards.map(card=>{
  const contact='<span class="dl-t">Contact:</span>'
  const [details,tail,...rest]=card.split(contact)
  check(!rest.length&&tail?.includes('</ul>')&&card.split('class="dl-t"').length===4)
  const start='<div class="g g--m0 n-li"><div class="g--5 n-li-b n-li-b--br">'
  check(details.startsWith(start))
  const parts=details.slice(start.length).split('<div class="n-li-t">')
  check(parts.shift()===''&&(parts.length===1||parts.length===2))
  const [subject,dates,...extra]=parts.pop().split('</div><div class="n-li-a"></div></div><div class="g--7 n-li-b"><div class="g g--m0"><div class="g--10"><ul class="dl">')
  const a=/^<a href="(\/bid-listings\/([a-z0-9-]{3,85}))" title="([^"<>]+)">([^<>]+)<\/a>$/.exec(subject)
  check(a&&clean(a[3])===clean(a[4])&&dates&&!extra.length)
  const links=[...card.matchAll(/href="(\/bid-listings\/[^"]+)"/g)]
  check(links.length===2&&links.every(m=>m[1]===a[1]))
  let id
  // Drupal may omit the number field but retain its empty wrapper.
  // A nonempty wrapper must still contain an exact project number.
  if(parts.length&&parts[0]!=='</div>'){
   const code=/^<div class="field field-name-field-event-project-number field-type-text field-type-string field-label-hidden field__items field-items"><div> ([A-Za-z0-9][A-Za-z0-9 .-]{2,54}) <\/div><\/div><\/div>$/.exec(parts[0])
   check(code)
   id=code[1]
   const slug=id.toLowerCase().replaceAll('.','').replace(/[ -]+/g,'-')
   check(a[2]===slug||a[2]===slug+'-0')
  }else{
   // A numeric CMS path without an event number is a posting reference.
   check(/^\d{6,10}$/.test(a[2]))
   id='Boston posting '+a[2]
  }
  const m=/^<li class="dl-i"><span class="dl-t">Posted:<\/span><span class="dl-d">([^<]+)<\/span><\/li><li class="dl-i"><span class="dl-t">Due:<\/span><span class="dl-d">([^<]+)<\/span><\/li><li class="dl-i">$/.exec(dates)
  check(m)
  const [posted,issued]=stamp(m[1]),[due,time]=stamp(m[2])
  const minute=t=>(parseInt(t)%12+(t.endsWith('pm')?12:0))*60+Number(t.slice(-4,-2))
  check(posted<due||posted===due&&minute(issued)<=minute(time))
  return {id,label:clean(a[4]),posted,due,path:a[1],revision:issued+' '+time}
 })
}
function manchester(page,day,clean,today){
 const header='<caption>Bid/RFP Information</caption><tbody><tr><td>Bid#</td><td>Description</td><td>Download PDF</td><td>Bid Opening</td><td>Addenda</td><td>&nbsp;Results</td></tr>'
 const sections=page.split(header)
 check(sections.length===2&&page.split('<caption>Bid/RFP Information').length===2&&
  page.includes('<title> Bid Opportunities and Results </title>')&&page.includes('title="City of Manchester NH Official Web Site"')&&
  page.includes('<form method="post" action="'+new URL(cities.mht[2]).pathname+'" id="Form"'))
 const end=sections[1].indexOf('</tbody></table>')
 const rows=sections[1].slice(0,end).split('<tr>'),out=[]
 check(end>0&&rows.shift()===''&&rows.length>0&&rows.length<=150)
 for(const row of rows){
  const cells=[...row.matchAll(/<td(?: style="text-align: center;")?>(.*?)<\/td>/g)]
  check(cells.length===6&&cells.map(m=>m[0]).join('')+'</tr>'===row&&cells.every(m=>!/<\/?(?:td|tr)\b/i.test(m[1])))
  const [code,title,link,clock,changes,result]=cells.map(m=>m[1])
  const id=clean(code),text=clean(clock)
  check(/^(?:\d{7}|RF[PBQ]-[A-Z]{2,12}-20\d\d-\d{2,4})$/.test(id))
  // Despite the column heading, use only a literal RFB/RFP/RFQ due
  // label. Keep a separate questions cutoff in the revision evidence.
  const m=/^(?:Questions Due(?: by|:)? (\d\d?\/\d\d?\/(?:20)?\d\d)(?: at (?:1[0-2]|0?[1-9]):[0-5]\d[ap]m\.?)? )?(RF[PBQ]) Due(?: by|:)? (\d\d?\/\d\d?\/(?:20)?\d\d) (?:By:?|at) (?:1[0-2]|0?[1-9]):[0-5]\d([ap]m)?$/i.exec(text)
  const due=m&&day(m[3])
  check(due&&(!m[1]||day(m[1])&&day(m[1])<=due))
  if(due<today)continue
  check(m[4]&&['','&nbsp;'].includes(result)&&clean(link)===m[2].toUpperCase()&&
   /^<a href="[^"]+">RF[PBQ]<\/a>$/.test(link)&&!/<(?!\/?p>)/.test(clock))
  const subject=/^<p>([^<>]+)<\/p>(?:<p>Questions:[^<>]*<\/p>)?$/.exec(title)
  check(subject||!/[<>]/.test(title))
  check(changes==='&nbsp;'||/^(?:<a href="[^"]+">Addendum \d+(?: Attachment)?<\/a>)+$/.test(changes.replace(/<\/?p>/g,'')))
  const files=[...link.matchAll(/href="([^"]+)"/g),...changes.matchAll(/href="([^"]+)"/g)]
  const amended=changes!=='&nbsp;'
  check(files.length<=26&&
   files.every(([,file])=>/^\/Portals\/2\/Departments\/purchasing\/[A-Za-z0-9_ .-]{1,170}\.pdf(?:\?ver=[0-9-]+)?$/i.test(file)&&
    !/\.\.|cancel|withdraw|rescind|postpon|award/i.test(file)&&[...file.matchAll(/(?<!\d)\d{7}(?!\d)/g)].every(h=>h[0]===id)))
  out.push({id,label:clean(subject?subject[1]:title),due,revision:text,amended,
   summary:JSON.stringify([clean(changes),files.map(m=>m[1])])})
 }
 return out
}
export function cityBids(b,html,add,at,day,clean,publishable,summaries){
 const [state,buyer,url,parse,timeZone='America/New_York']=cities[b.key]||[]
 check(state&&state===b.state&&buyer===b.name&&url===b.url&&b.limited===true&&!b.fips)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone})
 const ids=new Set(),paths=new Set()
 for(const {id,label,due,posted,path,revision,summary,amended,mandatory} of parse(page,day,clean,today,at)){
  check(!ids.has(id)&&(!path||!paths.has(path))&&(!posted||posted<=today)&&
   publishable(label)&&label.length<=145&&!/cancel|withdraw|closed|award|rescind|postpon|reject|sole source|\bRFI\b|�/i.test(label)&&
   Date.parse(due)-Date.parse(today)<=366*86400000)
  if(path)paths.add(path)
  if(due<today)continue
  ids.add(id)
  if(summary)summaries?.set(id,summary)
  add(id,label,due,path||url,buyer,posted,revision+(mandatory?' mandatory':''),null,null,{amended,mandatory})
 }
 check(ids.size)
}

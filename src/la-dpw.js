// Only the county's RFB-IS purchasing rows. RAMP is a separate regional
// index with its own identifiers and posting dates. Never follow a form.
export const dpw={
 key:'county06037',name:'Los Angeles County, CA · Public Works purchasing (RFB-IS)',state:'CA',
 fips:'06037',format:'laDpw',limited:true,url:'https://dpw.lacounty.gov/contracts/opportunities.aspx'
}
export function dpwCode(b){
 if(Object.keys(dpw).every(k=>b[k]===dpw[k]))return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
function day(text){
 const m=/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/.exec(text)
 check(m)
 const date=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date))
 return date
}
const head='<table id="contract_table" name="contract_table"><thead><tr><th style="display:none;"></th>'+
 '<th>Name</th><th class="chead">Open</th><th class="chead">Close</th></tr></thead><tbody>'
const end='</tbody></table>'
export function laDpw(b,html,add,at){
 check(dpwCode(b)&&html.length<=450000)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').replace(/> </g,'><').trim()
 const once=re=>(page.match(re)||[]).length===1
 check(page.endsWith('</html>')&&!/<(?:base|template)\b|rel="next"/i.test(page)&&once(/<title\b/gi)&&
  page.includes('<title> Do Business With Public Works - Opportunities </title>')&&
  once(/<form\b/gi)&&once(/<\/form>/gi)&&once(/<table\b/gi)&&once(/<\/table>/gi)&&
  once(/id="main_lblTotal"/gi)&&once(/id="main_ddlPhase"/gi)&&once(/id="main_ddlProjectType"/gi))
 const form=page.split('<form method="post" action="./opportunities.aspx" id="form1" class="form-horizontal" role="form">')[1]?.split('</form>')[0]
 check(form?.includes('<h1>Business Opportunities</h1>')&&form.includes(head)&&form.includes(end))
 const [filters,body]=form.split(head)
 const options=(key,selected)=>{
  const list=filters.split('id="main_'+key+'" title="Type">')[1]?.split('</select>')[0]
  check(list?.startsWith(selected)&&(list.match(/\bselected=/gi)||[]).length===1)
  return list
 }
 check(options('ddlProjectType','<option selected="selected" value="CONS,AEDBID,AEDRFP,ASDRFP,RFB">All</option>')
  .includes('<option value="RFB">Purchasing Opportunities</option>'))
 options('ddlPhase','<option selected="selected" value="CURRENTLY ADVERTISED">Open</option>')
 const total=Number(/<span id="main_lblTotal" class="opportunities badge">Total: ([1-9]\d?)<\/span>/.exec(filters)?.[1])
 const rows=body.split(end)[0].split('<tr>')
 check(rows.shift()===''&&rows.length===total&&(page.match(/lnkProjectID_/gi)||[]).length===total)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'})
 const ids=new Set(),out=[]
 for(const [index,row] of rows.entries()){
  const addendum=/<span id="main_lvContract_OpportunitiesLayoutTemplate_ctl00_(\d+)_Label1_(\d+)" class="addendum">\(Addendum Count: ([1-9]\d?)\)<\/span>/.exec(row)
  if(addendum)check(addendum[1]===String(index)&&addendum[2]===addendum[1])
  const clean=addendum?row.replace('<div class="scope">'+addendum[0]+'</div><div class="bidexpress">','<div class="scope"></div><div class="bidexpress">'):row
  const parts=/^<td style="display:none;">([^<>]+)<\/td><td><div class="scope">([^<>]*)<\/div><a id="main_lvContract_OpportunitiesLayoutTemplate_ctl00_(\d+)_lnkProjectID_(\d+)" href="([^"<>]+)">([^<>]+)<\/a><div class="scope"><\/div><div class="bidexpress"><\/div><\/td><td>([\d/]*)<\/td><td>([\d/]*)<\/td><\/tr>$/.exec(clean)
  check(parts)
  const [,hidden,scope,a,c,href,label,start,finish]=parts
  check(hidden===label&&a===String(index)&&c===a)
  const id=label.split(' - ')[0]
  check(!ids.has(id)&&label.startsWith(id+' - '))
  ids.add(id)
  if(/^[A-Z]{2,4}\d{6,8}$/.test(id)&&
    ['cons/ProjectDetailAdv','asd_rfp/ProjectDetail','aed_rfp/ProjectDetail','aed_bid/ProjectDetail'].some(p=>href===p+'.aspx?project_id='+id))continue
  check(/^RFB-IS-\d{8}$/.test(id)&&!scope&&href==='rfb/ProjectDetail.aspx?project_id='+id)
  const title=label.slice(id.length+3).replaceAll('&amp;','&')
  check(/^[a-zA-Z0-9][a-zA-Z0-9 .&()#,:/'_-]{2,139}$/.test(title)&&
   !/&(?! )|https?|www\.|\.\.|ignore |instructions|prompt|withdraw|award|cancel|sole source|postpon|addend|amendment|^RFI\b|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(title))
  const opened=day(start),due=day(finish)
  check(opened<=today&&opened<=due&&Date.parse(due)-Date.parse(opened)<=366*86400000)
  if(due>=today)out.push([id,title,due,href,'Los Angeles County',opened,addendum?'Addendum count '+addendum[3]:''])
 }
 for(const entry of out)add(...entry)
}

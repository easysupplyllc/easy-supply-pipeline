// Anderson lists FY27 alongside historical contracts. No packet or
// timezone is asserted. Requalify the fiscal rollover before switching.
const url='https://www.andersoncountysc.org/work-live/for-businesses/purchasing/'
export function andersonCode(b){
 if(b.key==='county45007'&&b.fips==='45007'&&b.name==='Anderson County, SC'&&
    b.state==='SC'&&b.format==='anderson'&&b.limited===true&&b.url===url)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const heading='<h1 class="text-center useful-document-header">'
const grid='<table class="table table-striped table-responsive-md" border="0"><thead class="thead-white"><tr>'+
 '<th>Bid #</th><th>Description</th><th>Due By</th><th>Awarded</th></tr></thead><tbody>'
function deadline(raw){
 const m=/^(\d\d?)\/(\d\d?)\/(26|27) @ (1[0-2]|0?[1-9]):[0-5]\d [ap]\.?m\.?$/.exec(raw)
 check(m)
 const day='20'+m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(day>='2026-07-01'&&day<'2027-08-01'&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day))
 return day
}
export function anderson(b,html,add,at){
 check(andersonCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 const parts=page.split(heading+'Current Bids and Contracts</h1>')
 check(parts.length===2&&page.endsWith('</html>')&&!/<base\b/i.test(page)&&
  page.includes('<title>Purchasing Department - Anderson County South Carolina</title>')&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&
  page.includes('All Formal Sealed Request for Bids are advertised in (SCBO) South Carolina Business Opportunities'))
 const section=parts[1].split(heading+'Past Bids and Contracts</h1>')
 check(section.length===2)
 const current=section[0]
 check(current.includes('<span>2027 Bids and Contracts</span>')&&
  (current.match(/<table\b/gi)||[]).length===1&&(current.match(/<tbody/gi)||[]).length===1&&
  !/\bhidden\b|display\s*:\s*none|visibility\s*:\s*hidden|pagination|next page|load more/i.test(current))
 const body=current.split(grid)[1]?.split('</tbody></table>')
 check(body?.length===2)
 const rows=[...body[0].matchAll(/<tr><td>([^<>]*)<\/td><td>([^<>]*)<\/td><td>([^<>]*)<\/td><td>([^<>]*)<\/td><\/tr>/g)]
 check(rows.length<=200&&rows.map(m=>m[0]).join('')===body[0]&&
  (current.match(/<tr\b/gi)||[]).length===rows.length+1)
 let expected,latest=''
 const active=[]
 for(const [,id,title,raw,status] of rows){
  if(!id&&!title&&!raw&&!status&&expected===undefined)continue
  check(/^27-\d{3}$/.test(id)&&title.trim())
  const n=Number(id.slice(3))
  if(expected===undefined)check(n>=21)
  else check(n===expected)
  expected=n-1
  const due=deadline(raw)
  if(latest<due)latest=due
  if(due<today)continue
  check(!status&&title.length<=140&&!/cancel|withdraw|postpon|award|\bRFI\b|addendum|pre-?bid|@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|�|&(?!amp;)/i.test(title))
  active.push([id,title,due,url,b.name,null,raw])
 }
 check(expected===0&&Date.parse(today)-Date.parse(latest)<=45*86400000)
 for(const args of active)add(...args)
}

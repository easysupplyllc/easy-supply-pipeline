// County Internal Services, first ten RFPs only. BIDS is a different
// listing. Do not follow attachment or Workday links or infer a time.
const url='https://clark.wa.gov/internal-services/request-proposal-1'
export function clarkCode(b){
 if(b.key==='county53011'&&b.fips==='53011'&&b.format==='clarkRfp'&&b.state==='WA'&&
    b.limited===true&&b.name==='Clark County, WA'&&b.url===url)return b.fips
}
// Identify the failed invariant, never the card text or any link.
const checks=new Set(['scope','identity','pager','view','card count','field count',
 'heading','dates','structure','duplicate','calendar','order','title','status','length','freshness'])
export const clarkReason=value=>checks.has(value)?value:'unclassified'
export class ClarkLayout extends Error{
 constructor(reason){
  super('layout')
  this.check=clarkReason(reason)
 }
}
function check(reason,ok){if(!ok)throw new ClarkLayout(reason)}
const dateFormat=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'})
function date(text){
 check('calendar',/^[A-Za-z]+, [A-Za-z]+ [1-9]\d?, 20\d\d$/.test(text))
 const [,month,day,year]=text.replaceAll(',','').split(' ')
 const m='January February March April May June July August September October November December'.split(' ').indexOf(month)
 const d=new Date(Date.UTC(Number(year),m,Number(day)))
 check('calendar',Number.isFinite(+d)&&dateFormat.format(d)===text)
 return d.toISOString().slice(0,10)
}
const start='<div class="views-row">'
const heading=/^<div class="views-field views-field-title bg-primary p-3 text-white mt-4 mb-3"><strong class="field-content">([^<>]{1,300})<\/strong><\/div><div class="views-field views-field-field-id-number ml-3"><div class="field-content"><strong>RFP Number:<\/strong> ([1-9]\d{1,6}) ?<\/div><\/div>/
const dates=/<div class="views-field views-field-field-open-dates ml-3"><div class="field-content"><strong>Release Date:<\/strong> ([^<>]{12,38})<br \/><strong>Closing Date:<\/strong> ([^<>]{12,38})<\/div><\/div>/
export function clarkRfp(b,html,add,at){
 check('scope',clarkCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check('identity',page.endsWith('</html>')&&page.includes('<title>REQUEST for PROPOSAL | Clark County</title>')&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&page.includes('Clark County, WA is a local government agency'))
 check('pager',page.includes('<a href="?page=0" title="Current page" aria-current="page">')&&
  page.includes('<a href="?page=1" title="Go to next page" rel="next">')&&
  (page.match(/title="Current page" aria-current="page"/g)||[]).length===1&&!/<base\b/i.test(page))
 const body=page.match(/<div class="view view-purchasing-items view-id-purchasing_items view-display-id-purchasing_item_rfp_embed js-view-dom-id-[a-f0-9]{64}"><div class="view-content">([^]*?)<\/div><nav class="pager"/)?.[1]
 check('view',body&&body.startsWith(start)&&!/\bhidden\b|display\s*:\s*none|visibility\s*:\s*hidden/i.test(body))
 const cards=body.slice(start.length).split(start)
 check('card count',cards.length===10)
 for(const field of ['views-row','views-field-title','RFP Number:','Release Date:','Closing Date:'])
  check('field count',page.split(field).length===11)
 const seen=new Set(),active=[]
 let last=today,latest=''
 for(const card of cards){
  const id=card.match(heading),range=card.match(dates)
  check('heading',id)
  check('dates',range)
  check('structure',card.endsWith('</div></div>'))
  check('duplicate',!seen.has(id[2]))
  seen.add(id[2])
  const posted=date(range[1]),due=date(range[2])
  check('order',posted<=last&&posted<=due)
  last=posted
  if(due>latest)latest=due
  if(due<today)continue
  const label=id[1].replace(/&amp;/g,'&').replace(/&#039;/g,"'").trim()
  check('title',label&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|&(?:#\w+|\w+);/i.test(label))
  check('status',!/cancel|withdraw|postpon|rescinded|\b(?:closed|awarded|RFI)\b/i.test(card.replace(/<[^>]*>/g,' ')))
  // Preserve the work description, marking omitted bridge identifiers explicitly.
  const title=label.length>145&&/^DESIGN ENGINEERING SERVICES [^–]+ – .+\(No\. \d+\)/.test(label)
   ?label.split(' – ')[0]+' …':label
  check('length',title.length<=145)
  active.push(['RFP '+id[2],title,due,url,b.name,posted,'Listed close '+due])
 }
 // Only a recent, complete first page supports an empty sample.
 check('freshness',active.length||Date.parse(today)-Date.parse(latest)<=90*86400000)
 for(const args of active)add(...args)
}

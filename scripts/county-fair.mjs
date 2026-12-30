// Read public RFQ titles only. The directory's "Open" tab can include
// stale notices and meeting dates. Its status is never issuer confirmation.
import {classify} from '../src/markets.js'
import {checkListing} from '../src/feed-health.js'
import {createHash} from 'node:crypto'

const check=ok=>{if(!ok)throw Error('layout')}
const clean=s=>s.replace(/&amp;/g,'&').replace(/&#x27;|&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
function date(s){
 const m=s.match(/^([A-Z][a-z]{2}) (\d{1,2}), (20\d\d)$/)
 check(m)
 const iso=m[3]+'-'+String(months.indexOf(m[1])+1).padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
 return iso
}

export function fairCounty(b,html,prior,at=new Date().toISOString()){
 checkListing(html)
 const county=b.county.toLowerCase().replace(/ county$/,'').replaceAll(' ','-')
 const path=b.state.toLowerCase()+'/'+county
 const origin='https://www.faircounty.com'
 check(/^[a-z]{2}\/[a-z0-9-]+$/.test(path)&&b.url===origin+'/counties/'+path+'/rfqs')
 const body=html.split('</main>')[0].replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 check(html.includes('</main>')&&body.includes('<link rel="canonical" href="'+b.url+'"'))
 const title=clean(body.match(/<title>([^<]+)<\/title>/)?.[1]||'')
 check(title.startsWith(b.county+', '+b.state+' ')&&title.endsWith(' | FairCounty'))
 const total=body.match(/>Open: <strong>(\d+)<\/strong>/)?.[1]
 check(total&&body.includes('Showing all bids.'))
 const section=body.split(/<h2[^>]*>Open \(\d+\)<\/h2>/)
 check(section.length===2&&body.includes('>Open ('+total+')</h2>'))
 const cards=section[1].split('<h2')[0].split('<li class="usa-collection__item">').slice(1)
 check(cards.length===Number(total))
 const rows=[],seen=new Set(),keys=[],undated=[]
 const baseline=new Set(b.source.undated||[])
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at))
 for(const card of cards){
  const m=card.match(/<h3 class="usa-collection__heading"><a href="(\/bids\/[a-z]{2}\/[a-z0-9-]+\/[a-z0-9-]+)">([^<]+)<\/a><\/h3>/)
  check(m&&m[1].startsWith('/bids/'+path+'/')&&card.includes('</span>Open</span>'))
  const title=clean(m[2])
  const dates=[...card.matchAll(/<li class="usa-collection__meta-item">Due ([^<]+)<\/li>/g)]
  check(dates.length<=1&&dates.length===(card.match(/>Due\b/g)||[]).length)
  const indexDate=dates.length?date(dates[0][1]):null
  const href=origin+m[1]
  if(!title||title.length>300||/@|https?:|[<>]/i.test(title))continue
  if(/\b(?:cancel(?:l?ed|lation)|closed|awarded|bid results?|bid tabulations?|minutes|agendas?|board meeting|commissioners? meeting|work session|public hearing|holiday schedule|websites? by|property tax|foreclosure|meeting notice|office closure|no longer accepting)\b/i.test(title))continue
  if(indexDate?indexDate<day:[...title.matchAll(/\b(20\d\d)\b/g)].some(m=>m[1]<day.slice(0,4)))continue
  if(!/[a-z]{2}/i.test(title.replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi,'')))continue
  if(seen.has(href))continue
  seen.add(href)
  keys.push([href,title,indexDate])
  if(!indexDate){
   const key=createHash('sha256').update(JSON.stringify([href,title])).digest('hex').slice(0,20)
   undated.push(key)
   if(baseline.has(key))continue
  }
  rows.push({code:b.code,href,title,due:null,indexDate,indexOnly:true,groups:classify(title)})
 }
 const hash=createHash('sha256').update(JSON.stringify([b.url,keys.sort()])).digest('hex')
 const result={hash,changed:hash!==(prior?.hash||b.source.hash),rows,indexOnly:true}
 // Baseline builder only. Never put raw historical titles in the registry.
 if(!b.source.hash)result.undated=undated.sort()
 return result
}

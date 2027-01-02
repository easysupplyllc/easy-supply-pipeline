// The city publishes a calendar, without a field identifying receipt vs
// opening. Keep the listing time, never project it as a response cutoff.
// Only the municipal page is a discovery route. No attachment requests.
const site='https://www.opkansas.gov/bids-and-proposals'
const name='City of Overland Park, KS'
const widget='36e4cb9c-0337-4860-ac85-d3742f2392d4'
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function stamp(text,day){
 const m=/^([A-Z][a-z]{2,8})\.? ([1-9]|[12]\d|3[01]), (20\d\d) at (1[0-2]|[1-9])(?::([0-5]\d))? ([ap])\.m\.$/.exec(text)
 check(m)
 const n=months.findIndex(x=>x===m[1]||x.slice(0,3)===m[1]||x==='September'&&m[1]==='Sept')
 check(n>=0)
 const date=day((n+1)+'/'+m[2]+'/'+m[3])
 check(date)
 return date+' '+m[4]+':'+(m[5]||'00')+' '+m[6].toUpperCase()+'M'
}
export function overland(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='opks'&&b.url===site&&b.name===name&&b.state==='KS'&&b.limited===true&&!b.site&&!b.fips)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b|rel="next"/i.test(page)&&
  page.includes('<title>Bids and Proposals | Overland Park, KS - Official Website</title>')&&
  page.includes('<h1 id="versionHeadLine" class="headline">Bids and Proposals</h1>')&&
  page.includes('The City advertises for bids online')&&page.split('cp-format--event ').length===2)
 const parts=page.split('id="widget'+widget+'"')
 check(parts.length===2)
 const section=parts[1].split('id="interiorContentContainer3TS"')
 check(section.length===2)
 const grid=section[0],cards=grid.split('data-testid="contentItem"').slice(1)
 check(cards.length&&cards.length<=60&&Number.isFinite(Date.parse(at))&&
  ['?contentId=','<h2','class="widgetMeta contentItem-secondary"','class="widgetDesc"'].every(k=>grid.split(k).length===cards.length+1))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const seen=new Map(),titles=new Map()
 const wrappers=[...grid.matchAll(/data-id="([a-f0-9-]{36})" data-testid="contentItem"/g)]
 check(wrappers.length===cards.length)
 for(const [index,card] of cards.entries()){
  const m=/<h2 class="widgetTitle"><a id="content-item-title-([a-f0-9-]{36})-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})" href="\?contentId=\2" [^<>]*><div class="cp-fieldWrapper">([^<>]+)<\/div><\/a><\/h2><div class="widgetMeta contentItem-secondary"><div class="cp-fieldWrapper">([^<>]+)<\/div><\/div><div class="widgetDesc">/.exec(card)
  check(m&&m[1]===widget&&wrappers[index][1]===m[2])
  const id='OP-'+m[2],label=clean(m[3]),listed=stamp(m[4],day)
  check(publishable(label)&&label.length<=125&&/^(?:E-)?(?:BID|RF[PQB]|IFB) - \S/i.test(label)&&
   !/cancel|withdraw|postpon|\b(?:closed|awarded|results|RFI)\b/i.test(label)&&
   Date.parse(listed.slice(0,10))-Date.parse(today)<=366*86400000)
  // Bind link changes to reviews via the existing digest path. Exclude
  // contact paragraphs and keep external addresses out of the register.
  const desc=card.split('class="widgetDesc">')[1].split('<p>Contact:')[0]
  const docs=[...desc.matchAll(/<a href="(https:\/\/[^"<>]+)"[^<>]*>([^<>]+)<\/a>/g)].map(x=>[x[1],clean(x[2])])
  check(docs.length&&docs.length===desc.split('<a ').length-1&&docs[0][1]===label)
  const summary=JSON.stringify(docs),signature=JSON.stringify([label,listed,summary])
  check((!seen.has(id)||seen.get(id)===signature)&&(!titles.has(label)||titles.get(label)===id))
  if(seen.has(id))continue
  seen.set(id,signature)
  titles.set(label,id)
  if(listed.slice(0,10)<today)continue
  summaries?.set(id,summary)
  add(id,label,null,'?contentId='+m[2],name,null,'Listed '+listed,'',b.state)
 }
}

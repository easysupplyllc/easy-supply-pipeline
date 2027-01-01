// Cross-check server-rendered open cards against the city's embedded
// publication data. Never execute page code or follow packet links.
const issuer='City of Hutchinson, KS'
const url='https://www.hutchinsonks.gov/open-bids'
const widget='29311c7e-01d9-4e96-8917-5907980841e8'
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const zone='America/Chicago'
const local=new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'short',month:'short',day:'numeric',
 year:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'})
const check=ok=>{if(!ok)throw Error('layout')}
function stamp(utc){
 check(typeof utc==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(utc)&&
  Number.isFinite(Date.parse(utc))&&new Date(utc).toISOString()===utc.slice(0,-1)+'.000Z')
 return Date.parse(utc)
}
export function hutchinson(b,page,add,at,clean,publishable,summaries){
 check(b.key==='hutchks'&&b.name===issuer&&b.url===url&&b.state==='KS'&&b.limited===true&&!b.fips)
 const [html,tail,extra]=page.split('<script type="application/json" id="__PRELOADED_STATE__">')
 check(tail&&extra===undefined&&tail.includes('</script>')&&page.trimEnd().endsWith('</html>')&&
  html.includes('<title>Open Bids | Hutchinson, KS</title>')&&
  html.includes('<h1 id="versionHeadLine" class="headline">Open Bids</h1>')&&!/<base\b/i.test(html))
 let state
 try{state=JSON.parse(tail.slice(0,tail.indexOf('</script>')))}catch{throw Error('layout')}
 const feed=state?.widgets?.universal?.[widget],ids=feed?.autoPopulatedContentItems
 check(state?.organizations?.org?.name==='KS-Hutchinson'&&state.organizations.org.friendlyName==='Hutchinson, KS'&&
  feed?.widgetId===widget&&feed.isInitialized===true&&Array.isArray(feed.itemsUnableToRender)&&!feed.itemsUnableToRender.length&&
  Array.isArray(ids)&&ids.length&&ids.length<=60&&ids.length===feed.autoPopulatedTotalResults&&new Set(ids).size===ids.length&&
  Object.values(state.contentItems||{}).filter(x=>x?.contentTypeName==='bid-opportunity').length===ids.length)
 const cards=html.split('id="content-item-title-'+widget+'-').slice(1)
 check(cards.length===ids.length)
 const codes=new Set(),now=Date.parse(at),active=[]
 for(const [i,id] of ids.entries()){
  const item=state.contentItems[id],data=item?.data,title=data?.Name?.iv
  check(typeof id==='string'&&uuid.test(id)&&item?.id===id&&item.contentTypeName==='bid-opportunity'&&
   item.status==='Published'&&Number.isSafeInteger(item.version)&&item.version>0&&typeof title==='string'&&
   publishable(title)&&!/\b(?:cancel\w*|withdraw\w*|postpon\w*|awarded|closed|RFI|rejected|rescind\w*)\b/i.test(title))
  const code=/^(20\d\d-\d{2,4}) (.{3,130})$/.exec(title)
  const packets=data.BidPacket?.iv,results=data.BidResults?.iv
  check(code&&!codes.has(code[1])&&Array.isArray(results)&&results.length===0&&
   Array.isArray(packets)&&packets.length>0&&packets.length<=50&&packets.every(x=>typeof x==='string'&&uuid.test(x))&&
   new Set(packets).size===packets.length)
  codes.add(code[1])
  const row=/^([a-f0-9-]+)" href="\?contentId=([a-f0-9-]+)" class="cp-cursor--pointer widgetTitle--link" rel="noreferrer"><div class="cp-fieldWrapper">([^<>]+)<\/div><\/a><\/h2><div class="widgetMeta contentItem-secondary"><div class="cp-fieldWrapper">([^<>]+)<\/div><\/div>/.exec(cards[i])
  const close=stamp(data.SubmissionDeadline?.iv),created=stamp(item.created),edited=stamp(item.lastModified)
  check(row&&row[1]===id&&row[2]===id&&clean(row[3])===title&&created<=edited&&edited<=now&&
   created<close&&close-created<=366*86400000&&close%60000===0)
  const display=local.format(close).replace(/\s+/g,' ').replace(/ ([AP])M /,(_,x)=>' '+x.toLowerCase()+'.m. ')
  check(row[4]===display&&/ C[SD]T$/.test(display))
  if(close<=now)continue
  const clock=display.split(', ').at(-1)
  const due=new Date(close).toLocaleDateString('sv-SE',{timeZone:zone})
  summaries?.set(code[1],JSON.stringify([item.version,item.lastModified,data.SubmissionDeadline.iv,packets]))
  active.push([code[1],code[2],due,url+'?contentId='+id,issuer,null,clock,clock])
 }
 check(active.length)
 for(const args of active)add(...args)
}

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {jurisdictionReport,countyFeeds,countyCode} from '../src/jurisdictions.js'
import counties from '../src/counties.json' with {type:'json'}
import {slots} from '../src/network.js'
import worker from '../src/worker.js'

test('Census denominator and direct source mappings have distinct scopes',()=>{
 const states=Object.keys(counties)
 const all=Object.values(counties).flat()
 assert.equal(states.length,51)
 assert.equal(new Set(all.map(([code])=>code)).size,3144)
 assert.equal(all.length,3144)
 assert.equal(counties.CT.length,9)
 for(const b of slots){
  const id=countyCode(b)
  if(id)assert.ok(counties[b.state]?.some(([code])=>code===id),b.key)
 }
 assert.ok(countyFeeds.size>=293)
 assert.equal(countyCode({format:'civic',name:'Franklin, VA',state:'VA'}),'51620')
 assert.equal(countyCode({format:'civic',name:'Franklin County, VA',state:'VA'}),'51067')
 assert.equal(countyCode({format:'civic',name:'Orange County, NC',state:'NC'}),'37135')
 assert.equal(countyCode({format:'civic',name:'Montgomery County Schools',state:'MD'}),undefined)
 assert.equal(countyCode({format:'gc',name:'Clay County, MO',state:'MO'}),undefined)
 assert.equal(countyCode({format:'civic',name:'James City County Housing Portal, VA',state:'VA'}),undefined)
})
test('distinguish sampled scope, failed, initial, current and unconnected sources',()=>{
 const checked='2026-12-19T22:00:00Z'
 const data=jurisdictionReport([
  {key:'tx',status:'updated',pages:40,refreshed:39,limited:true,checked},
  {key:'mdopen',status:'failed',checked},
  {key:'sc',status:'updated',limited:true,checked,read:1},
  {key:'mdmcps',status:'updated',checked}
 ])
 assert.equal(data.totals.states,50)
 assert.equal(data.totals.areas,3144)
 assert.equal(data.totals.currentStatePortals,1)
 assert.equal(data.totals.currentDirect,0)
 assert.equal(data.states.find(x=>x.state==='TX').portal.status,'check')
 assert.equal(data.states.find(x=>x.state==='MD').portal.status,'gap')
 assert.equal(data.states.find(x=>x.state==='DC').portal,null)
 const md=jurisdictionReport([{key:'mdopen',status:'updated',checked}],'MD')
 assert.equal(md.states[0].counties.find(x=>x.code==='24031').status,'current')
 assert.equal(md.totals.currentDirect,1)
})
test('geography GET fails closed on storage loss and invalid state',async()=>{
 const get=query=>worker.fetch(new Request('https://example.org/api/jurisdictions'+query),{PUBLIC_READ_ONLY:'true'})
 assert.equal((await get('?state=XX')).status,400)
 assert.equal((await get('?state=__proto__')).status,400)
 const data=await (await get('?state=va')).json()
 assert.equal(data.totals.areas,133)
 assert.equal(data.totals.currentDirect,0)
 assert.ok(data.states[0].check>0)
 assert.ok(data.states[0].gaps>0)
})
test('report distinct sampled jurisdictions and surface restricted siblings independently of packet access',()=>{
 const checked='2026-12-20T12:47:55.000Z'
 const fresh={status:'updated',checked,pages:1,refreshed:1,limited:true,read:0,health:{condition:'empty'}}
 const restricted={status:'failed',checked,health:{condition:'challenge',stale:true}}
 const rows=[{...fresh,key:'county36055'},{...restricted,key:'county36055plans'},
  {...fresh,key:'nyscr',read:2,health:{condition:'current'}},{...restricted,key:'nyogs'}]
 const ny=jurisdictionReport(rows,'NY')
 assert.equal(ny.totals.currentDirect,1)
 assert.equal(ny.totals.currentStatePortals,1)
 assert.deepEqual(ny.quality.direct,{sampledOnly:1,emptyOnly:1,partial:1,restricted:1,stale:1,layout:0,moved:0})
 assert.deepEqual(ny.states[0].quality,ny.quality.direct)
 assert.deepEqual(ny.quality.statePortals,{...ny.quality.direct,emptyOnly:0})
 assert.equal(ny.states[0].portal.feeds.find(f=>f.key==='nyscr').packetAccess,'login')
 const both=jurisdictionReport([rows[0],{...fresh,key:'county36055plans'}],'NY')
 assert.equal(both.quality.direct.sampledOnly,1)
 assert.equal(both.quality.direct.partial,0)
 const failed=jurisdictionReport([{...restricted,key:'county36055'},rows[1]],'NY')
 assert.equal(failed.quality.direct.restricted,1)
 assert.equal(failed.quality.direct.emptyOnly,0)
 assert.equal(failed.quality.direct.sampledOnly,0)
})
test('unconfirmed referrals, stale feeds and incomplete grouped samples cannot earn current credit',()=>{
 const base={status:'updated',checked:'2026-12-20T12:47:55.000Z',limited:true}
 const tx={...base,key:'tx',pages:40,refreshed:40,health:{condition:'mixed'},pageConditions:{current:35,empty:5}}
 // A mixed group of healthy pages can earn sampled coverage, but Texas
 // additionally requires the returned page identities and slot evidence.
 const sc={...tx,key:'scmore',read:8,pages:9,refreshed:9,pageConditions:{current:8,empty:1}}
 assert.equal(jurisdictionReport([sc],'SC').quality.statePortals.sampledOnly,1)
 assert.equal(jurisdictionReport([tx],'TX').totals.currentStatePortals,0)
 for(const change of [{originVerified:false},{health:{condition:'current',stale:true}},{refreshed:39}]){
  assert.equal(jurisdictionReport([{...sc,...change}],'SC').totals.currentStatePortals,0)
  assert.equal(jurisdictionReport([{...tx,...change}],'TX').totals.currentStatePortals,0)
 }
 const result=jurisdictionReport([{...tx,status:'failed',refreshed:38,pageConditions:{current:38,restricted:1,layout:1}}],'TX')
 assert.equal(result.quality.statePortals.restricted,1)
 assert.equal(result.quality.statePortals.layout,1)
 assert.equal(result.totals.currentStatePortals,0)
})

test('an empty Texas civic board cannot stand in for the separate county bidding system',async()=>{
 const {combine}=await import('../src/network.js')
 const now='2026-12-27T21:30:00.000Z'
 const entries=[['city250','48029','https://www.bexar.org/581/Purchasing-Department',/CivCast/],
  ['coepcountytx','48141','https://www.epcounty.com/892/List-of-Bids',/Ion Wave/]]
 for(const [key,code,url,message] of entries){
  const b=slots.find(x=>x.key===key)
  const board={...b,checked:now,attempted:now,items:[],read:0}
  for(const failure of [null,'HTTP 403']){
   const [feed]=combine([{...board,failure}],Date.parse(now))
   assert.equal(feed.limited,true)
   assert.equal(feed.referral,undefined)
   assert.equal(feed.url,b.url)
   assert.equal(feed.pages,1)
   assert.equal(feed.scopeSource,url)
   assert.match(feed.officeScope,message)
   const tx=jurisdictionReport([feed],'TX')
   const row=tx.states[0].counties.find(c=>c.code===code)
   assert.equal(row.feeds.length,1)
   assert.equal(row.feeds[0].scopeSource,url)
   assert.equal(row.status,failure?'check':'current')
   assert.equal(row.quality.emptyOnly,!failure)
   assert.equal(row.quality.sampledOnly,!failure)
   assert.equal(tx.quality.direct.sampledOnly,failure?0:1)
   assert.equal(tx.totals.currentStatePortals,0)
  }
 }
})

test('Colorado county listings do not cover separate Rocky Mountain notices',async()=>{
 const {combine}=await import('../src/network.js')
 const at='2026-12-27T22:30:00.000Z'
 const references=[
  ['city258','08014','https://broomfield.org/1737/How-to-do-Business-with-Broomfield',/Formal/],
  ['uslogancountyco','08075','https://www.logancountyco.gov/264/Links',/Logan County/],
  ['county08093','08093','https://www.parkcountyco.gov/87/Public-Works',/Public Works/]
 ]
 for(const [key,code,url,scope] of references){
  const b=slots.find(r=>r.key===key)
  assert.ok(!slots.some(r=>r.url===url||r.referral===url))
  for(const [read,failure] of [[0,null],[2,null],[2,'HTTP 403']]){
   const [feed]=combine([{...b,checked:at,attempted:at,items:[],read,failure}],Date.parse(at))
   assert.equal(feed.url,b.url)
   assert.equal(feed.limited,true)
   assert.match(feed.officeScope,scope)
   assert.match(feed.officeScope,/BidNet/)
   assert.equal(feed.scopeSource,url)
   const report=jurisdictionReport([feed],'CO')
   const row=report.states[0].counties.find(r=>r.code===code)
   assert.equal(row.feeds.length,1)
   assert.equal(row.feeds[0].scopeSource,url)
   assert.equal(row.status,failure?'check':'current')
   assert.equal(row.quality.sampledOnly,!failure)
   assert.equal(row.quality.emptyOnly,!failure&&!read)
   assert.equal(report.totals.currentStatePortals,0)
  }
 }
})

test('separate purchasing channels qualify only their exact county boards and never add a dispatch',async()=>{
 const {countyChannel}=await import('../src/county-channels.js')
 const {combine}=await import('../src/network.js')
 const checked='2026-12-27T22:47:54.000Z'
 const cases=[
  ['usbrunswickcountync','37019',/Brunswick County.*website or.*newspapers.*bidder list/,'m/FAQ'],
  ['usjacksoncountyil','17077',/Jackson County.*Sheriff.*vehicle.*November 2026/,'369/Competitive-Bids'],
  ['county48381','48381',/Randall County.*Beacon.*form.*attachment links.*email/,'247/Purchasing'],
  ['county53077','53077',/Yakima County.*division bids.*Public Purchase.*addenda.*unless/,'2540/Current-Bid-Openings'],
  ['county12075','12075',/Levy County.*OpenGov.*solicitations.*responses/,'422/Solicitations'],
  ['uswilsoncountytn','47189',/Wilson County.*Vendor Registry.*expired/i,'344/Current-Solicitations-Bids-RFPs-RFQs'],
  ['uskendallcountytx','48259',/Kendall County.*Beacon Bid.*attachments/,'503/Auction-Bid-Opportunities'],
  ['cograntcountynm','35017',/Grant County.*Public Purchase.*Vendor Registry/,'185/Purchasing'],
  ['usbentoncountymn','27009',/Benton County.*QuestCDN.*Highway/,'256/Public-Works-Highway'],
  ['usdouglascountywi','55031',/Douglas County.*Highway.*2026.*asphalt.*gravel.*addenda/,'1193/Bids-Contracts'],
  ['board7','48215',/Hidalgo.*OpenGov.*solicitations.*electronic bids/,'3116/Current-Solicitations'],
  ['coamherstcountyva','51009',/Amherst.*local newspapers.*public facilities.*direct solicitation/,'275/RFPs-Bids'],
  ['usfranklinmo','29071',/Franklin.*BidNet Direct.*Vendor Registry/,'213/Bids'],
  ['uswinonacounty','27169',/Winona.*transportation.*QuestCDN/,'221/Bid-Information'],
  ['uschippewacountywi','55017',/Chippewa County Housing Authority.*separate/,'310/Bids-RFPs'],
  ['city75','13059',/Athens-Clarke.*OpenGov/,'bids'],
  ['usdawsoncountyga','13085',/Dawson.*BidNet Direct.*Vendor Registry/,'315/Purchasing'],
  ['uslumpkincounty','13187',/Lumpkin.*BidNet Direct.*Dahlonega Nugget/,'222/Purchasing'],
  ['usdentoncounty','48121',/Bonfire.*registration/,'1434/Bid-Opportunities'],
  ['city294','53061',/ProcureWare/,'3706/Purchasing-Portal'],
  ['usmonroecountyfl','12087',/Monroe County.*Bonfire/,'134/Purchasing-Administrative-Oversight'],
  ['cosummitcountyutah','49043',/Summit County.*U3P/,'2629/Requests-for-Proposals-RFPs-Bids'],
  ['cowasatchcounty','49051',/Wasatch County.*separate RFPs/,'398/RFPs-and-Bids'],
  ['cosanjuancountywa','53055',/Public Works.*MRSC/,'2074/Current-Bid-Documents'],
  ['uswhitmancounty','53075',/engineering bids separately/,'516/Engineering-Projects-Related-Documents'],
  ['coklickitatcounty','53039',/Goods & Services Bidding and Bid Results/,'sitemap'],
  ['city111','42029',/Public Purchase/,'174/Procurement-General-Services'],
  ['ussarpy','31153',/eBid/,'270/Purchasing'],
  ['uslucascountyoh','39095',/Oracle and Bid Express/,'3322/Bid-Opportunities'],
  ['city14','51540',/Charlottesville.*OpenGov/,'912/Bids-Proposals'],
  ['cokwc','51101',/King William.*formal.*eVA/,'226/Procurement'],
  ['cowarrencountyva','51187',/Warren.*bids.*proposals.*eVA/,'185/Procurement'],
  ['city39','24021',/OpenGov/,'2706/Vendor-Registration'],
  ['coburlingtoncountynj','34005',/Ion Wave/,'490/Bid-Solicitations'],
  ['cocapemaycountynj','34009',/Purchasing Portal/,'1072/Bids-and-RFPs'],
  ['uswebbcountytx','48479',/eBid.*Ion Wave/,'PurchasingAgent/'],
  ['city53','37071',/Gaston County.*Public Works.*Information Technology.*separately/,'244/Purchasing'],
  ['cocecilcountymd','24015',/OpenGov/,'269/Procurement'],
  ['city47','24045',/OpenGov/,'433/New-Bidders-and-New-Vendors'],
  ['usgtcountymi','26055',/MITN/,'169/Bid-Opportunities'],
  ['usclaycountymo','29047',/solicitation PDFs/,'365/Bid-Opportunities'],
  ['uscomalcounty','48091',/Texas Purchasing Group.*BidNet Direct/,'182/Purchasing'],
  ['cowaynecountyny','36117',/OpenGov.*January 2026/,'745/Purchasing'],
  ['city13','51161',/through 2024.*eVA.*sealed bids/,'85/Purchasing'],
  ['conassaucountyny','36059',/formal and informal solicitation boards for information only/,'1884/Purchasing'],
  ['city108','42133',/PennBid/,'370/Purchasing'],
  ['usblounttn','47009',/Ion Wave, sampled separately/,'165/Purchasing'],
  ['uscolumbiacountyga','13073',/Bonfire/,'309/Bid-Contracting-Opportunities'],
  ['uscampbellcountyva','51031',/eVA/,'268/Bids-and-RFPs'],
  ['cogtcountysc','45043',/BidNet Direct.*November 2025/,'172/Purchasing'],
  ['colancastercountysc','45057',/OpenGov and Workday/,'391/Open-Solicitations'],
  ['coectorcountytx','48135',/OpenGov/,'338/Purchasing'],
  ['uselliscountytx','48139',/Ion Wave.*sampled separately/,'102/Purchasing',['iwelliscounty']]
 ]
 for(const [key,code,pattern,path,referrals=[]] of cases){
  const b=slots.find(x=>x.key===key)
  assert.match(b.officeScope,pattern)
  assert.ok(b.scopeSource.endsWith('/'+path))
  assert.ok(!slots.some(r=>r.url===b.scopeSource))
  assert.deepEqual(slots.filter(r=>r.referral===b.scopeSource).map(r=>r.key),referrals)
  for(const patch of [{key:'other'},{state:'XX'},{format:'ion'},{url:b.url+'?other'}])
   assert.equal(countyChannel({...b,...patch}),undefined)
  for(const [read,failure] of [[0,null],[2,null],[2,'HTTP 403']]){
   const [feed]=combine([{...b,items:[],read,checked,attempted:checked,failure}],Date.parse(checked))
   const area=jurisdictionReport([feed],b.state).states[0].counties.find(r=>r.code===code)
   assert.equal(area.feeds[0].scopeSource,b.scopeSource)
   assert.equal(area.feeds[0].officeScope,b.officeScope)
   assert.equal(area.quality.sampledOnly,!failure)
   assert.equal(area.quality.emptyOnly,!read&&!failure)
   assert.equal(area.status,failure?'check':'current')
   assert.equal(feed.url,b.url)
  }
 }
})

test('an empty Blount county board cannot make the separate Ion Wave sample complete',async()=>{
 const {combine}=await import('../src/network.js')
 const checked='2026-12-27T23:47:59.000Z'
 for(const failure of [null,'HTTP 403']){
  const boards=slots.filter(b=>['usblounttn','iwblounttn'].includes(b.key)).map(b=>({...b,confirmedUrl:b.url,
   read:0,items:[],checked,attempted:checked,failure:b.key==='iwblounttn'?failure:null}))
  const report=jurisdictionReport(combine(boards,Date.parse(checked)),'TN')
  const area=report.states[0].counties.find(c=>c.code==='47009')
  assert.equal(report.totals.currentDirect,1)
  assert.equal(area.feeds.length,2)
  assert.equal(area.quality.sampledOnly,true)
  assert.equal(area.quality.partial,!!failure)
  assert.equal(area.feeds.find(f=>f.key==='iwblounttn').scopeSource,undefined)
 }
})

test('a mirrored advertisement or response portal does not downgrade or expand county posting coverage',async()=>{
 const {countyChannel}=await import('../src/county-channels.js')
 const {combine}=await import('../src/network.js')
 const checked='2026-12-28T00:47:54.000Z'
 for(const [key,code,scope,path,originalLimited=false] of [
  ['city113','42071',/Lancaster County.*bid alerts.*Public Purchase.*county.*24 hours/,'https://lancastercountypa.gov/DocumentCenter/View/17968/Public-Purchase---Vendor-Instructions?bidId='],
  ['cohaywoodcountync','37087',/Haywood County.*vendor registration.*procurement overview.*vendor guide/,'353/Doing-Business-with-Haywood-County'],
  ['city31','51067',/Franklin County.*bid board.*email alerts.*amendments/,'305/Procurement'],
  ['uslakecountyca','06033',/Lake County.*County General and Sheriff/,'List.aspx'],
  ['uswashingtoncountymn','27163',/Washington County.*Vendor Information.*Library.*Community Corrections.*Public Works/,'List.aspx'],
  ['usrockislandcountyil','17161',/Rock Island County.*Bidders Information.*Fleet.*Jail.*Sheriff/,'List.aspx'],
  ['cocravencountync','37049',/Craven County.*W-9.*commodity.*does not guarantee alerts.*bid board/,'269/How-To-Do-Business-With-Craven-County'],
  ['board0','37057',/Davidson County.*furniture.*RFPs and RFQs.*tabulations/,'List.aspx'],
  ['city34','51165',/Rockingham County Finance.*three competitive quotes.*5,000.*80,000.*threshold/,'690/Procurement'],
  ['usbeaufortcountync','37013',/Beaufort County.*alerts.*proposals.*qualifications.*surplus.*county sales/,'List.aspx'],
  ['county39023','39023',/Clark County highway.*prime contractors.*County Engineer.*addenda/,'389/Contract-Projects',true],
  ['uspittcountync','37147',/Pitt County.*optional.*category.*bid board/,'m/newsflash/Archive/Item/1949?arcId=3952'],
  ['copittsylvaniacountyva','51143',/Pittsylvania County.*alerts.*website.*documents and addenda/,'441/Doing-Business-with-Pittsylvania-County'],
  ['colouisacounty','51109',/Louisa County.*eVA.*vendor terms/,'574/Procurement-Information'],
  ['cobutlercountypa','42019',/Butler County.*cooperative.*COSTARS.*Sourcewell.*TIPS/,'837/Cooperative-Purchasing'],
  ['costeubencountyny','36101',/Steuben County.*mail.*Purchasing.*bid delivery/,'332/Purchasing'],
  ['usjeffcomo','29099',/Jefferson County.*optional.*alerts.*submit/,'https://jeffcomo.gov/176/New-Vendor-Requests'],
  ['usdesotocountyms','28033',/DeSoto County.*Vendor Self-Serve.*registration.*submission/,'https://desotocountyms.gov/216/Procurement'],
  ['county06023','06023',/Humboldt County.*alerts.*interest form.*enroll/,'https://www.humboldtgov.org/280/Purchasing',true],
  ['county13139','13139',/Hall County.*addenda.*website.*email.*suppliers.*solicitation/,'DocumentCenter/View/22199/How-to-Do-Business-with-Hall-County-Hand-Out-2026',true],
  ['county24001','24001',/Allegany County.*Public Works.*online specifications.*official plans.*plan holder/,'371/Bid-Information-Awards',true],
  ['city66','37135',/Orange County.*addenda.*website.*download.*email alerts/,'List.aspx'],
  ['county53015','53015',/Cowlitz County.*MRSC.*vendor list.*small works.*annually/i,'911/Small-Works-Roster',true],
  ['board2','36015',/Chemung County.*Elmira.*BidNet.*packages.*addenda.*free/,'439/Sealed-Bid-Information'],
  ['city112','42017',/Bucks County.*PennBid.*registration.*download.*electronic/,'264/Purchasing-Department'],
  ['board31','42079',/Luzerne County.*new vendors.*W-9.*application.*delivery/,'m/faq?cat=63'],
  ['cohenrycountyva','51089',/Henry County.*vendor list.*three.*nonresponses/,'229/Vendor-Information'],
  ['city203','29183',/St. Charles Business Record.*sealed.*blue ink/,'626/Bid-Opportunities'],
  ['cogloucestercountynj','34015',/Gloucester County.*mail.*RFQs.*newspaper/,'453/Bid-Request-for-Proposal-Information'],
  ['uscoffeecountytn','47031',/Coffee County.*Bids & RFPs.*registration.*separate/,'175/Purchasing'],
  ['usmadisoncountytn','47113',/Madison County.*Bid Information.*status report.*forms/,'701/Bid-Information'],
  ['county13185','13185',/Lowndes County.*all addenda/,'363/Bids',true],
  ['county36053','36053',/Madison County.*registration.*BidNet.*specifications/,'m/faq?cat=28',true],
  ['county24035','24035',/Queen Anne’s County.*some.*eMaryland Marketplace.*amendments/,'593/Procurement',true],
  ['coschuylercountyny','36097',/Schuyler County.*Empire State Purchasing Group.*BidNet/,'174/Purchasing'],
  ['cosccwi','55109',/St. Croix County Facilities.*Rivertown Newspapers.*builders exchanges/,'155/Facilities-Management-Division'],
  ['county55097','55097',/Portage County.*VendorNet/,'340/Purchasing-Department',true],
  ['city10','51177',/formal IFBs and RFPs.*eVA/,'368/Bidders-List'],
  ['city11','51107',/iSupplier.*online.*addenda/,'929/Current-Solicitations']
 ]){
  const b=slots.find(x=>x.key===key)
  assert.match(b.officeScope,scope)
  assert.equal(b.scopeSource,path.startsWith('https://')?path:new URL('/'+path,b.url).href)
  assert.ok(!slots.some(r=>r.url===b.scopeSource))
  assert.deepEqual(slots.filter(r=>r.referral===b.scopeSource).map(r=>r.key),['county55097','county13185'].includes(key)?[key]:[])
  assert.equal(b.limited,originalLimited)
  assert.equal(countyChannel({...b,url:b.url+'?other'}),undefined)
  assert.equal(countyChannel({...b,state:'WV'}),undefined)
  if(key==='board0'||key==='board2'||key==='county53015')assert.equal(countyChannel({...b,url:b.url.toLowerCase()}),undefined)
  for(const limited of [false,true]){
   const config={...b,limited,confirmedUrl:b.url}
   const [feed]=combine([{...config,...countyChannel(config),checked,attempted:checked,
    items:[],read:2}],Date.parse(checked))
   const report=jurisdictionReport([feed],b.state)
   const area=report.states[0].counties.find(a=>a.code===code)
   assert.equal(area.feeds.length,1)
   assert.equal(area.feeds[0].scopeSource,b.scopeSource)
   assert.equal(area.quality.sampledOnly,limited)
   assert.equal(report.totals.currentDirect,1)
  }
 }
})

test('state purchasing directions remain gaps regardless of similarly named activity',()=>{
 const guides=[
  ['NH','NH Bureau of Purchase and Property','www.nheconomy.com',/Purchase and Property.*state goods.*agency websites.*USNH Purchasing/],
  ['CO','Colorado VSS and CDOT','vss.state.co.us',/Vendor Self Service offline on Jan 1, 2027.*CDOT Business Center.*Cities and counties/],
  ['CA','Cal eProcure','fiscal.ca.gov',/California State Contracts Register.*advertised bids.*agreements/],
  ['FL','MyFloridaMarketPlace','www.dms.myflorida.com',/Vendor Information Portal.*SAP Business Network.*VIP account/],
  ['KY','Vendor Self Service','www.education.ky.gov',/Public Access.*state agency.*Education.*registration/],
  ['OH','OhioBuys','dam.assets.ohio.gov',/Public Solicitations.*browser check.*commodity.*status/],
  ['KS','Kansas eSupplier','admin.ks.gov',/Bid Solicitations.*Additional Bid Opportunities.*registration/],
  ['TN','Edison','www.tn.gov',/without registering.*registration for awards.*category codes/],
  ['CT','CTsource','portal.ct.gov',/Bid Board.*without registering.*require registration/],
  ['MD','eMaryland Marketplace Advantage','procurement.maryland.gov',/schools.*eMMA.*NAICS/],
  ['ME','Maine VSS','www.maine.gov',/goods.*Public Access.*Vendor Self-Service.*RFQs.*October 1, 2025/],
  ['MI','SIGMA VSS','www.michigan.gov',/open bids.*planned projects.*omit/],
  ['RI','Ocean State Procures','ridop.ri.gov',/OSP.*Register.*RIVIP.*municipal.*school/],
  ['OK','Oklahoma Supplier Portal','oklahoma.gov',/Public Events.*login.*evaluation/],
  ['WV','wvOASIS','www.state.wv.us',/Published Solicitations.*category.*Attachments.*final assembly/],
  ['WI','VendorNet','doa.wi.gov',/without registering.*UW campuses.*eSupplier/],
  ['NC','eVP','eprocurement.nc.gov',/public.*commodity codes.*Ariba.*sourcing contact/],
  ['ND','NDBuys','www.omb.nd.gov',/Open Opportunities.*university.*Registration/],
  ['SD','ESM Solutions','www.sd.gov',/vendor link.*quotes.*agency link/],
  ['VA','eVA','dgs.virginia.gov',/public bulletin board.*commodities/],
  ['WY','Public Purchase','ai.wyo.gov',/registration.*24 hours/]
 ]
 for(const [state,system,host,pattern] of guides){
  const inputs=[{key:system,status:'updated',read:100,checked:'2026-12-29T04:47:00Z'}]
  const report=jurisdictionReport(inputs,state)
  const {portal,counties}=report.states[0]
  assert.deepEqual(portal,jurisdictionReport(inputs).states.find(r=>r.state===state).portal)
  assert.equal(portal.status,'gap')
  assert.deepEqual([portal.feeds,portal.quality,portal.guidance.monitored],[undefined,undefined,false])
  assert.deepEqual([report.totals.statePortals,report.totals.currentStatePortals,report.totals.currentDirect],[0,0,0])
  assert.ok(counties.every(c=>!c.guidance))
  assert.equal(portal.guidance.system,system)
  assert.equal(new URL(portal.guidance.source).origin,'https://'+host)
  assert.match(portal.guidance.instructions,pattern)
  assert.equal(portal.guidance.reviewed,state==='CO'?'2027-01-01':'2026-12-29')
  portal.guidance.monitored=true
  assert.equal(jurisdictionReport([],state).states[0].portal.guidance.monitored,false)
 }
})

import {manualRoutes,bindManualRoutes} from '../public/markets.js'

test('manual portal links belong only to verified state gaps, never a county, monitored state or unsafe destination',()=>{
 const report=jurisdictionReport([])
 const copy=structuredClone(report)
 const html=manualRoutes(report)
 assert.deepEqual(report,copy)
 assert.match(html,/CA · Cal eProcure/)
 assert.match(html,/ME · Maine VSS/)
 assert.ok(html.includes('https://www.maine.gov/dafs/bbm/procurementservices/vendors"'))
 assert.match(html,/CO · Colorado VSS and CDOT/)
 assert.match(html,/NH · NH Bureau of Purchase and Property/)
 assert.doesNotMatch(html,/No verified guide/)
 assert.match(html,/www\.state\.wv\.us/)
 assert.equal(html.match(/Official guidance/g).length,25)
 assert.equal(manualRoutes({...report,states:report.states.toReversed()}),html)
 const find=st=>report.states.find(x=>x.state===st).portal
 const nh=find('NH').guidance
 const page=nh.source
 assert.ok(html.includes('href="'+page+'"'))
 for(const url of [page+'?redirect=1',page+'#offsite',page+'/unreviewed',page.replace('www.','')]){
  nh.source=url
  assert.match(manualRoutes(report),/No verified guide for NH[.]/)
 }
 nh.source=page
 const g=find('CA').guidance
 find('TX').guidance={...g,system:'monitored Texas'}
 find('CO').guidance={...g,monitored:true,system:'false credit'}
 find('MD').guidance.instructions='<img src=x> & "script"'
 for(const source of [page,'https://example.org','javascript:alert(1)','https://example.gov@evil.org','https://user@example.gov','https://example.gov:4433','bad']){
  g.source=source
  const view=manualRoutes(report)
  assert.match(view,/&lt;img src=x&gt; &amp; &quot;script&quot;/)
  assert.match(view,/No verified guide for CA, CO\./)
  // Match the injected host, not the middle of Bonneville County.
  assert.doesNotMatch(view,/monitored Texas|false credit|<img|evil\.org|Cal eProcure/)
 }
 assert.throws(()=>manualRoutes(jurisdictionReport([],'CA')),/Incomplete/)
 report.states.push(report.states[0])
 assert.throws(()=>manualRoutes(report),/Invalid/)
})

test('manual guidance loads only on demand with one read per open panel and isolated retry',async t=>{
 const body={},panel={isConnected:true,open:false,querySelector:()=>body}
 const calls=[]
 let finish
 t.mock.method(globalThis,'fetch',(url,options)=>{
  calls.push([url,options])
  return new Promise(resolve=>{finish=resolve})
 })
 bindManualRoutes(panel)
 await panel.ontoggle()
 assert.equal(calls.length,0)
 panel.open=true
 const first=panel.ontoggle()
 await panel.ontoggle()
 assert.deepEqual(calls,[['/api/jurisdictions',{cache:'no-store'}]])
 finish(new Response('',{status:503}))
 await first
 assert.match(body.textContent,/retry/)
 const second=panel.ontoggle()
 finish(Response.json(jurisdictionReport([])))
 await second
 assert.match(body.innerHTML,/CA · Cal eProcure/)
 await panel.ontoggle()
 assert.equal(calls.length,2)
 const other={},removed={...panel,querySelector:()=>other}
 bindManualRoutes(removed)
 const last=removed.ontoggle()
 removed.isConnected=false
 finish(Response.json(jurisdictionReport([])))
 await last
 assert.equal(other.innerHTML,undefined)
})

import {countyStructure,localOffices,planningGaps} from '../public/county-offices.js'

test('Massachusetts and Rhode Island keep all twelve geographic gaps separate from procurement coverage',()=>{
 const summary=jurisdictionReport([])
 const groups=localOffices(summary).filter(g=>g.state!=='AK')
 assert.deepEqual(groups.map(g=>[g.state,g.areas.map(r=>r.code)]),[
  ['MA',['25003','25009','25011','25013','25015','25017','25027']],
  ['RI',['44001','44003','44005','44007','44009']]
 ])
 assert.deepEqual(summary.states.filter(s=>s.noCountyGovernment).map(s=>s.state),['AK','MA','RI'])
 assert.equal(summary.totals.areas,3144)
 for(const {state,areas,source} of groups){
  const d=jurisdictionReport([],state),r=d.states[0]
  assert.deepEqual([r.areas,r.gaps,r.direct,d.shared.areas],state==='MA'?[14,14,0,0]:[5,5,0,0])
  assert.deepEqual(r.noCountyGovernment,summary.states.find(x=>x.state===state).noCountyGovernment)
  assert.match(source,/^https:\/\/www\.census\.gov\/.*2022ISD\.pdf#page=335$/)
  assert.deepEqual(r.counties.filter(x=>x.countyGovernment).map(({code,name,...rest})=>{
   assert.deepEqual(rest,{status:'gap',countyGovernment:'none'})
   return {code,name}
  }),areas)
  const rows=r.counties.toReversed(),first=rows.find(x=>x.countyGovernment)
  assert.deepEqual(countyStructure(state,rows),r.noCountyGovernment)
  assert.equal(countyStructure(state,[...rows,first]),undefined)
  for(const edit of [{status:'check'},{name:'Suffolk County'},{code:'25025'},{feeds:[]},{sharedAuthority:'other'}])
   assert.equal(countyStructure(state,rows.map(x=>x===first?{...x,...edit}:x)),undefined)
 }
 const html=manualRoutes(summary)
 assert.match(html,/Berkshire County.*Franklin County.*Worcester County/)
 assert.match(html,/Bristol County.*Washington County/)
 assert.match(html,/NY · Suffolk County/)
 assert.doesNotMatch(manualRoutes({...summary,countyPages:[]}),/Suffolk County|Nantucket County/)
 assert.doesNotMatch(html.replace('NY · Suffolk County',''),/Suffolk County|Nantucket County/)
 assert.equal(html.match(/Census Appendix A/g).length,1)
 assert.equal(html.match(/Official guidance/g).length,25)
 for(const edit of [x=>x.areas.pop(),x=>x.areas[0].name='<img>',x=>x.source+='?redirect',x=>x.year=2025,
  x=>x.areas[0]=x.areas[1]]){
  const copy=structuredClone(summary)
  edit(copy.states.find(x=>x.state==='RI').noCountyGovernment)
  assert.deepEqual(localOffices(copy).filter(g=>g.state!=='AK'),groups.slice(0,1))
  assert.doesNotMatch(manualRoutes(copy),/Providence County|<img|redirect/)
 }
 assert.deepEqual(localOffices({...summary,vintage:2025}),[])
})

test('Alaska uses the current statistical areas, without treating them as purchasing authorities',()=>{
 const report=jurisdictionReport([]),detail=jurisdictionReport([],'AK').states[0]
 const group=localOffices(report).find(r=>r.state==='AK')
 const expected=['02016','02050','02063','02066','02070','02105','02158','02180','02198','02240','02290']
 assert.ok(group)
 assert.deepEqual(group.areas.map(r=>r.code),expected)
 assert.equal(group.year,2026)
 assert.match(group.source,/^https:\/\/tigerweb\.geo\.census\.gov\/.*2026_acs26_ak\.html$/)
 assert.match(group.governmentSource,/2022ISD\.pdf#page=24$/)
 assert.deepEqual(detail.noCountyGovernment,report.states.find(r=>r.state==='AK').noCountyGovernment)
 assert.deepEqual([detail.areas,detail.direct,detail.gaps],[30,0,30])
 assert.deepEqual(detail.counties.filter(r=>r.countyGovernment),group.areas.map(r=>({...r,status:'gap',countyGovernment:'none'})))
 assert.equal(countyStructure('AK',[...detail.counties,{code:'02261',name:'Valdez-Cordova Census Area',status:'gap'}]),undefined)
 const view=manualRoutes(report)
 assert.match(view,/Chugach Census Area, Copper River Census Area/)
 assert.doesNotMatch(view,/Valdez-Cordova|Petersburg Census Area|Anchorage Municipality/)
 for(const bad of [{name:'Valdez-Cordova Census Area'},{status:'current'},{sharedAuthority:'county'},{code:'02261'}]){
  assert.equal(countyStructure('AK',detail.counties.map(r=>r.code==='02063'?{...r,...bad}:r)),undefined)
 }
 for(const edit of [g=>g.year=2022,g=>g.source+='?other',g=>delete g.governmentSource,
  g=>g.governmentSource='https://example.org/',g=>g.areas[1].code='02261',g=>g.areas.pop()]){
  const copy=structuredClone(report)
  edit(copy.states.find(r=>r.state==='AK').noCountyGovernment)
  const html=manualRoutes(copy)
  assert.doesNotMatch(html,/Chugach|2026_acs26_ak|example\.org/)
  assert.match(html,/Census Appendix A/)
 }
 const only=structuredClone(report)
 for(const s of only.states)if(s.state!=='AK')delete s.noCountyGovernment
 assert.match(manualRoutes(only),/Chugach Census Area/)
 assert.doesNotMatch(manualRoutes(only),/Census Appendix A/)
})

test('Connecticut planning regions identify councils without assigning purchasing or coverage',()=>{
 const report=jurisdictionReport([]),summary=report.states.find(r=>r.state==='CT')
 const detail=jurisdictionReport([],'CT'),ct=detail.states[0]
 const group=ct.planningCouncils
 assert.ok(group)
 assert.deepEqual(group,summary.planningCouncils)
 assert.equal(summary.noCountyGovernment,undefined)
 assert.deepEqual([ct.gaps,ct.direct,ct.current,detail.shared.areas],[9,0,0,0])
 assert.equal(group.monitored,false)
 assert.deepEqual(group.areas.map(({code,name})=>[code,name]),counties.CT)
 assert.equal(new Set(group.areas.map(r=>r.council)).size,9)
 assert.equal(group.areas.find(r=>r.code==='09120').council,'Connecticut Metropolitan Council of Governments')
 assert.equal(group.areas.find(r=>r.code==='09170').council,'South Central Regional Council of Governments')
 assert.deepEqual(ct.counties,counties.CT.map(([code,name])=>({code,name,status:'gap'})))
 assert.deepEqual(planningGaps('CT',ct.counties.toReversed()),group)
 for(const patch of [{name:'Fairfield County'},{code:'09120'},{status:'current'},{sharedAuthority:'test'},{feeds:[]}])
  assert.equal(planningGaps('CT',[{...ct.counties[0],...patch},...ct.counties.slice(1)]),undefined)
 const html=manualRoutes(report)
 assert.match(html,/Greater Bridgeport Planning Region.*Connecticut Metropolitan Council of Governments/)
 assert.match(html,/Western Connecticut Planning Region/)
 assert.match(html,/portal\.ct\.gov\/SOTS\/Register-Manual/)
 assert.equal(html.match(/Official guidance/g).length,25)
 for(const edit of [r=>r.gaps--,r=>r.direct++,r=>r.noCountyGovernment={},r=>delete r.planningCouncils,
  r=>r.planningCouncils.source+='?redirect',r=>r.planningCouncils.monitored=true,
  r=>r.planningCouncils.areas[1].council='<img>',r=>r.planningCouncils.areas[1].code='09110',
  r=>r.planningCouncils.areas[3].name='Fairfield County',r=>r.planningCouncils.areas.pop()]){
  const copy=structuredClone(report)
  edit(copy.states.find(r=>r.state==='CT'))
  const rendered=manualRoutes(copy)
  assert.doesNotMatch(rendered,/Planning Region|<img|redirect/)
  assert.match(rendered,/Census Appendix A/)
 }
})

test('Hawaii open grid screens goods, drops cancellations and never promotes opening times to cutoffs',async()=>{
 const {parseBoard}=await import('../src/boards.js')
 const b=slots.find(b=>b.key==='hiebuys')
 const row=(n,status)=>{
  const id='B-27-HIDOT-0000079'+n
  const cells=['<a href="/bso/external/bidDetail.sda?docId='+id+'&amp;external=true&amp;parentUrl=close">'+id+'</a>',id,'Department of Transportation','','','hidden contact','Promotional products','01/11/2027 2:30 PM','',status,'']
  return '<tr data-ri="'+n+'">'+cells.map(x=>'<td>'+x+'</td>').join('')+'</tr>'
 }
 const page='Aloha eBUYS - /view/search/external/advancedSearchBid.xhtml - openBids=true<th>Bid Opening Date</th><span class="ui-paginator-current">1-2 of 2</span><tbody id="bidSearchResultsForm:bidResultId_data">'+row(0,'Sent')+row(1,'Canceled')+'</tbody>'
 const result=parseBoard(b,page)
 assert.equal(result.items.length,1)
 assert.equal(result.items[0].due,null)
 assert.equal(result.items[0].opening,'01/11/2027 2:30 PM')
 assert.doesNotMatch(JSON.stringify(result),/hidden contact|00000791/)
 for(const broken of ['Sent','1-2 of 2','docId=','Bid Opening Date'])assert.throws(()=>parseBoard(b,page.replace(broken,'changed')),/layout/)
 assert.equal(jurisdictionReport([], 'HI').states[0].portal.status,'check')
})

test('State plans do not establish live bid dates or MOVERS access',async()=>{
 const {parseBoard}=await import('../src/boards.js')
 const b=slots.find(x=>x.key==='iddop')
 const at='2026-12-30T12:00:00Z'
 const r={name:'ITB 1474 - Uniforms',status:'On track',agency:'Corrections',project_completed_date:'',project_due_date:'2027-02-23',project_description:'Anticipated Close Date: 01/14/2027'}
 const report=JSON.stringify({generated_at:at,count:3,data:[r,{...r,status:'Completed'},{...r,project_description:'Close Date: 12/01/2026'}]})
 const items=parseBoard(b,report,false,null,at).items
 assert.equal(items.length,1)
 assert.equal(items[0].due,null)
 assert.equal(items[0].rev,'Tentative close 2027-01-14')
 assert.throws(()=>parseBoard(b,report,false,null,'2027-01-03T12:00:00Z'))
 const board=slots.find(x=>x.key==='moplan2')
 const html='State of Missouri - Upcoming Bid Opportunities<a href="?page=1" title="Current page"></a><table class="views-table views-view-table cols-6"><th>Projected Issuance</th><tr><td><strong>Printing - Validation Envelopes</strong><br>Agency</td><td>January</td><td>private</td><td></td><td>old award</td><td></td></tr></table>'
 const forecast=parseBoard(board,html).items
 assert.equal(forecast[0].due,null)
 assert.doesNotMatch(JSON.stringify(forecast),/private|old award/)
 assert.throws(()=>parseBoard(board,html.replace('page=1','page=0')))
 const mo=jurisdictionReport([{key:'moplan2',status:'updated',checked:at}],'MO').states[0].portal
 assert.equal(mo.status,'check')
 assert.deepEqual(mo.feeds.map(f=>f.key),['mofmdc'])
 assert.equal(mo.manual.monitored,false)
 assert.match(mo.manual.instructions,/MOVERS.*September 18, 2024.*earlier/)
 assert.equal(mo.forecast.status,'current')
})

test('State portal totals require issuer rows even after a successful request',()=>{
 const checked='2026-12-30T15:47:54.575Z'
 const source={key:'ak',status:'updated',pages:1,refreshed:1,checked,read:3,limited:true,health:{condition:'current'}}
 const run=patch=>jurisdictionReport([{...source,...patch}],'AK')
 for(const read of [0,null,undefined,-1,0.5,Infinity,'4',true]){
  const result=run({read})
  assert.equal(result.totals.currentStatePortals,0)
  assert.equal(result.states[0].portal.feeds[0].status,'check')
 }
 const empty=run({read:0,health:{condition:'empty'}})
 assert.equal(empty.states[0].portal.feeds[0].empty,true)
 assert.equal(empty.totals.currentStatePortals,0)
 assert.equal(run({health:{condition:'empty'}}).totals.currentStatePortals,0)
 assert.equal(run({read:3,refreshed:0}).totals.currentStatePortals,0)
 const verified=run({matches:0})
 assert.equal(verified.totals.currentStatePortals,1)
 assert.equal(verified.states[0].portal.feeds[0].read,3)
 const ny=jurisdictionReport([{...source,key:'nyogs',read:0},{...source,key:'nyscr',read:2}],'NY')
 assert.equal(ny.totals.currentStatePortals,1)
 assert.equal(ny.states[0].portal.quality.partial,true)
 assert.equal(ny.states[0].portal.feeds.find(x=>x.key==='nyogs').status,'check')
})

test('state guide timestamps reuse Eastern formatting across seasons and invalid observations',()=>{
 const report=jurisdictionReport([])
 const times=['2026-12-31T05:05:00Z','2026-06-01T04:05:00Z','bad',null]
 report.universities=times.map((checked,i)=>({checked,state:'ID',name:'Campus '+i,status:'initial',url:'https://example.edu/'}))
 const html=manualRoutes(report)
 for(const [i,stamp] of ['Dec 31, 12:05 AM ET','Jun 1, 12:05 AM ET','Invalid Date ET','Pending'].entries())
  assert.ok(html.includes('Campus '+i+'</b><p>initial · — listings · '+stamp+'</p>'))
})

test('Colorado outage guidance is dated, binds only the reviewed FAQ and never counts as restored discovery',()=>{
 const report=jurisdictionReport([{key:'deadlineCO',status:'updated',checked:'2027-01-01T12:00:00Z',read:5}])
 const co=report.states.find(x=>x.state==='CO').portal
 const page='https://vss.state.co.us/vendor-topics/solicitations/faqs/accessing-and-viewing-solicitations-faqs'
 assert.equal(co.indirect.status,'current')
 assert.equal(co.status,'gap')
 assert.equal(report.totals.currentStatePortals,0)
 const view=manualRoutes(report)
 assert.ok(view.includes('href="'+page+'"'))
 assert.match(view,/Colorado reported Vendor Self Service offline on Jan 1, 2027/)
 for(const source of [page+'?next=1',page+'#x',page+'/',page.replace('vss.',''),page.replace('vss.','other.')]){
  co.guidance.source=source
  assert.match(manualRoutes(report),/No verified guide for CO[.]/)
 }
 co.guidance.source=page
 report.states.find(x=>x.state==='KS').portal.guidance.source=page
 assert.match(manualRoutes(report),/No verified guide for KS[.]/)
})

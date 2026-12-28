// Each code identifies a geographic county equivalent. The Census
// classification is about general-purpose government, not exclusive
// purchasing authority. Keep one city observation, even for five areas.
const boroughs=[
 ['36005','Bronx County','Bronx'],
 ['36047','Kings County','Brooklyn'],
 ['36061','New York County','Manhattan'],
 ['36081','Queens County','Queens'],
 ['36085','Richmond County','Staten Island']
]
const dataset='https://data.cityofnewyork.us/d/dg92-zbpx'
const evidence={
 government:'https://www.census.gov/content/dam/Census/library/publications/2024/econ/2022ISD.pdf#page=221',
 geography:'https://portal.311.nyc.gov/article/?kanumber=KA-02877',
 notices:'https://www.nyc.gov/site/dcas/about/city-record.page',
 dataset
}
const stamp=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t

// A retained snapshot may still be inside its freshness window when the
// next attempt fails. Keep both times separate from credited samples.
function outage(r,h){
 const {lastSuccess,lastAttempt,nextCheck,retryAt}=h
 if(r.status!=='failed'||!Number.isSafeInteger(h.failures)||h.failures<1||
    !stamp(lastSuccess)||lastSuccess!==r.checked||!stamp(lastAttempt)||lastAttempt<=lastSuccess)return
 // The retained snapshot may be the original seed.
 const result={retainedAt:lastSuccess,lastAttempt}
 if(h.manualHold===false&&stamp(nextCheck)&&nextCheck>lastAttempt&&
    (retryAt===null||stamp(retryAt)&&nextCheck>=retryAt))result.nextCheck=nextCheck
 return result
}

// The accounting unit is one purchasing authority, even when
// several counties share it. Never treat prior rows as a live sample.
function observation(inputs,key,scope,host,matches,min,max){
 const rows=inputs.filter(r=>r.key===key)
 const hold=reason=>({key,scope,status:'check',reason})
 if(rows.length!==1)return hold(rows.length?'duplicate':'missing')
 const [r]=rows,h=r.health
 if(!h||h.host!==host||r.referral||r.originVerified===false||!matches(r))return hold('source')
 const goods=key==='ny'
 const conditions=['restricted','challenge','stale','layout','moved','initial','deferred','empty','transient','rate_limit','http','capacity']
 if(r.status!=='updated'||h.condition!=='current'||h.stale!==false||h.manualHold!==false||
    h.retryAt!==null||h.failures!==0){
  const condition=conditions.includes(h.condition)?h.condition:'check'
  const history=condition!=='check'&&outage(r,h)
  return {...hold('health'),condition,stale:h.stale===true,...(history?{outage:history}:{})}
 }
 // Reject retained seeds and a previous success paired with a later attempt.
 if(!stamp(r.checked)||h.lastAttempt!==r.checked||h.lastSuccess!==r.checked||
    (goods?r.attempted!==r.checked:r.refreshed!==1))return hold('observation')
 if(!Number.isSafeInteger(r.read)||r.read<min||r.read>max)return hold('sample')
 return {key,scope,status:'current',checked:r.checked,read:r.read}
}

function channel(inputs,key){
 const goods=key==='ny'
 const scope=goods?'Goods notices, latest 1,000 including awards':'Other solicitations, dated sample up to 500'
 return observation(inputs,key,scope,'data.cityofnewyork.us',
  r=>goods?r.href===dataset&&r.name==='New York City'&&r.kind==='Goods notices':
   r.url===dataset&&r.name==='NYC · services and construction'&&r.pages===1,
  goods?950:1,goods?1000:500)
}
export function cityRecord(inputs,areas){
 const mapped=boroughs.map(([code,name,borough])=>{
  const county=areas.find(r=>r.code===code&&r.name===name)
  return county&&{code,borough}
 })
 if(!mapped.every(Boolean))return []
 const feeds=['ny','nywide'].map(k=>channel(inputs,k))
 const count=feeds.filter(r=>r.status==='current').length
 return [{
  key:'nyc',name:'City of New York',government:'consolidated',areas:mapped,
  scope:'City Record samples only. No claim of individual borough postings, independent agency coverage or packet access.',
  evidence,feeds,status:count===2?'current':count?'partial':'check'
 }]
}

// The City's financial report identifies the county functions and
// explicitly separates the school district. PHLContracts is only one
// of the City's purchasing channels. Do not infer other portal access.
export function philadelphia(inputs,areas){
 const code='42101'
 if(!areas.some(a=>a.code===code&&a.name==='Philadelphia County'))return []
 const board='https://www.phlcontracts.phila.gov/bso/view/search/external/advancedSearchBid.xhtml?openBids=true'
 const sample=observation(inputs,'phl','PHLContracts open bids sample','www.phlcontracts.phila.gov',
  r=>r.pages===1&&r.limited===true&&r.name==='Philadelphia PHLContracts'&&r.url===board,1,25)
 return [{
  key:'philadelphia',name:'City of Philadelphia',government:'consolidated',areas:[{code}],
  scope:'Municipal and county functions. Excludes the school district and separate procurement sites. Packet access unverified.',
  evidence:{
   government:'https://www.phila.gov/media/20260420112330/annual-comp-financial-report-FY-2025.pdf#page=7',
   notices:'https://www.phila.gov/departments/procurement-department/contracts-information/available-contracts/'
  },
  feeds:[sample],status:sample.status
 }]
}

// Metro operates a shared tenant. An observed department on that
// tenant is evidence of a sample, never of authority over other buyers.
const portal='https://louisvilleky.bonfirehub.com/portal'
const key='bflouisvilleky'
const name='Louisville Metro · Bonfire'
export function metroBoard(b){
 return b.key===key&&b.name===name&&b.state==='KY'&&b.site===portal&&
  b.format==='bonfire'&&b.shard===21&&b.limited===false&&
  b.url==='https://louisvilleky.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData'
}
// Count only witnessed, public, open rows with a named Louisville
// department. A missing witness does not interrupt ordinary discovery.
export function metroSample(b,data,accepted){
 if(!metroBoard(b)||data?.success!==1||data.message!=='Success')return
 const {projects,departments}=data.payload
 if(!departments||typeof departments!=='object'||Array.isArray(departments)||
    Array.isArray(projects)||Object.keys(projects).length!==accepted.size)return
 const anchors=new Map([['895','Louisville Metro Police Department'],['903','Louisville Zoo']])
 let count=0
 for(const [id,p] of Object.entries(projects)){
  if(id!==p.ProjectID||!accepted.has(id)||p.ProjectVisibilityID!=='1'||p.ProjectStatusID!=='2'||
     p.ProjectSubStatusID!=='1'||typeof p.DepartmentID!=='string'||!Object.hasOwn(departments,p.DepartmentID))return
  const expected=anchors.get(p.DepartmentID)
  if(!expected)continue
  if(departments[p.DepartmentID]?.DepartmentName!==expected||typeof p.ReferenceID!=='string'||
     !/^(IFB|RFP|RFQ|RFA)\d{6}$/.test(p.ReferenceID))return
  count++
 }
 return count?{matched:count,total:accepted.size}:undefined
}
export function louisville(inputs,areas){
 const code='21111'
 if(!areas.some(a=>a.code===code&&a.name==='Jefferson County'))return []
 const sample=observation(inputs,key,'Metro department sample on Bonfire','louisvilleky.bonfirehub.com',
  r=>r.url===portal&&r.name===name&&r.pages===1&&r.limited===false,1,500)
 if(sample.status==='current'){
  const n=inputs.find(r=>r.key===key).metroRows
  if(!Number.isSafeInteger(n)||n<1||n>sample.read){
   sample.status='check'
   sample.reason='department'
   delete sample.read
   delete sample.checked
  }else sample.read=n
 }
 return [{
  key:'louisville',name:'Louisville/Jefferson County Metro Government',government:'consolidated',areas:[{code}],
  scope:'Only open notices identified with Louisville Metro Police or Louisville Zoo. Other municipalities, schools, deadlines and packet access are unverified.',
  evidence:{
   government:'https://legislature.ky.gov/LRC/Publications/Informational%20Bulletins/ib145.pdf#page=33',
   geography:'https://web.sos.ky.gov/land/cities.aspx?CTR=241',
   notices:'https://content.govdelivery.com/bulletins/gd/KYLOUISVILLE-3f59454?wgt_ref=KYLOUISVILLE_WIDGET_610',
   portal
  },
  feeds:[sample],status:sample.status
 }]
}

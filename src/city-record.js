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

// The accounting unit is one purchasing authority, even when
// several counties share it. Never treat prior rows as a live sample.
function observation(inputs,key,scope,host,matches,min,max){
 const rows=inputs.filter(r=>r.key===key)
 const hold=reason=>({key,scope,status:'check',reason})
 if(rows.length!==1)return hold(rows.length?'duplicate':'missing')
 const [r]=rows,h=r.health
 if(!h||h.host!==host||r.referral||r.originVerified===false||!matches(r))return hold('source')
 const goods=key==='ny'
 const conditions=['restricted','challenge','stale','layout','moved','initial','deferred','empty']
 if(r.status!=='updated'||h.condition!=='current'||h.stale!==false||h.manualHold!==false||
    h.retryAt!==null||h.failures!==0)return {...hold('health'),
     condition:conditions.includes(h.condition)?h.condition:'check',stale:h.stale===true}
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

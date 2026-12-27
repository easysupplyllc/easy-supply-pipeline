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

function channel(inputs,key){
 const goods=key==='ny'
 const scope=goods?'Goods notices, latest 1,000 including awards':'Other solicitations, dated sample up to 500'
 const rows=inputs.filter(r=>r.key===key)
 const hold=reason=>({key,scope,status:'check',reason})
 if(rows.length!==1)return hold(rows.length?'duplicate':'missing')
 const [r]=rows,h=r.health
 if(!h||h.host!=='data.cityofnewyork.us'||r.referral||r.originVerified===false||
    (goods?r.href!==dataset||r.name!=='New York City'||r.kind!=='Goods notices':
     r.url!==dataset||r.name!=='NYC · services and construction'||r.pages!==1))return hold('source')
 if(r.status!=='updated'||h.condition!=='current'||h.stale!==false||h.manualHold!==false||
    h.retryAt!==null||h.failures!==0)return hold('health')
 // Reject retained seeds and a previous success paired with a later attempt.
 if(!stamp(r.checked)||h.lastAttempt!==r.checked||h.lastSuccess!==r.checked||
    (goods?r.attempted!==r.checked:r.refreshed!==1))return hold('observation')
 if(!Number.isSafeInteger(r.read)||r.read<(goods?950:1)||r.read>(goods?1000:500))
  return hold('sample')
 return {key,scope,status:'current',checked:r.checked,read:r.read}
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

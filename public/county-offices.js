// Census of Governments 2022, Appendix A, A-2. Only the two
// "Unorganized areas bearing county designations" lists. No
// conclusion about special districts, councils or purchasing rights.
const source='https://www.census.gov/content/dam/Census/library/publications/2024/econ/2022ISD.pdf#page=335'
const designations=new Map([
 ['MA',[['25003','Berkshire'],['25009','Essex'],['25011','Franklin'],['25013','Hampden'],
  ['25015','Hampshire'],['25017','Middlesex'],['25027','Worcester']]],
 ['RI',[['44001','Bristol'],['44003','Kent'],['44005','Newport'],['44007','Providence'],['44009','Washington']]]
])
function evidence(pairs){
 return {source,year:2022,reviewed:'2026-12-29',areas:pairs.map(([code,name])=>({code,name:name+' County'}))}
}

// Never convert an absent, restricted or empty source into evidence
// of governmental structure. Suppress a conflicting designation
// until a new mapping or a changed geographic reference is reviewed.
export function countyStructure(state,rows){
 const pairs=designations.get(state)
 if(!pairs)return
 const record=evidence(pairs)
 for(const {code,name} of record.areas){
  const matches=rows.filter(r=>r.code===code||r.name===name)
  const [r]=matches
  if(matches.length!==1||r.code!==code||r.name!==name||r.status!=='gap'||r.feeds||r.sharedAuthority)return
 }
 return record
}

// The client can be a different revision from the API during deploy.
// Only show exact, complete matches. Never navigate a supplied link.
export function localOffices(report){
 const groups=[]
 if(report.vintage!==2026)return groups
 for(const [state,pairs] of designations){
  const matches=report.states.filter(r=>r.state===state)
  const item=matches[0]?.noCountyGovernment,expected=evidence(pairs)
  if(matches.length!==1||!Number.isSafeInteger(matches[0].gaps)||matches[0].gaps<pairs.length||!item||item.source!==source||
     item.year!==expected.year||item.reviewed!==expected.reviewed||!Array.isArray(item.areas)||
     item.areas.length!==pairs.length||!expected.areas.every(({code,name})=>
      item.areas.some(r=>r?.code===code&&r.name===name)))continue
  groups.push({state,...expected})
 }
 return groups
}

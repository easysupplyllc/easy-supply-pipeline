// Census of Governments 2022, Appendix A, A-2. Only the two
// "Unorganized areas bearing county designations" lists. No
// conclusion about special districts, councils or purchasing rights.
const source='https://www.census.gov/content/dam/Census/library/publications/2024/econ/2022ISD.pdf#page=335'
// Census of Governments, Alaska, Borough Governments. Use TIGERweb
// ACS26 statistical areas (05/S/H5), not historical Appendix A names.
const alaska='https://tigerweb.geo.census.gov/tigerwebmain/Files/bas27/tigerweb_bas27_county_2026_acs26_ak.html'
const governmentSource=source.replace('#page=335','#page=24')
const designations=new Map([
 ['AK',[['02016','Aleutians West'],['02050','Bethel'],['02063','Chugach'],
  ['02066','Copper River'],['02070','Dillingham'],['02105','Hoonah-Angoon'],
  ['02158','Kusilvak'],['02180','Nome'],['02198','Prince of Wales-Hyder'],
  ['02240','Southeast Fairbanks'],['02290','Yukon-Koyukuk']]],
 ['MA',[['25003','Berkshire'],['25009','Essex'],['25011','Franklin'],['25013','Hampden'],
  ['25015','Hampshire'],['25017','Middlesex'],['25027','Worcester']]],
 ['RI',[['44001','Bristol'],['44003','Kent'],['44005','Newport'],['44007','Providence'],['44009','Washington']]]
])
function evidence(state,pairs){
 if(state==='AK')return {source:alaska,year:2026,governmentSource,reviewed:'2026-12-29',
  areas:pairs.map(([code,name])=>({code,name:name+' Census Area'}))}
 return {source,year:2022,reviewed:'2026-12-29',areas:pairs.map(([code,name])=>({code,name:name+' County'}))}
}

// Never convert an absent, restricted or empty source into evidence
// of governmental structure. Suppress a conflicting designation
// until a new mapping or a changed geographic reference is reviewed.
export function countyStructure(state,rows){
 const pairs=designations.get(state)
 if(!pairs)return
 if(state==='AK'&&rows.filter(r=>r.name?.endsWith(' Census Area')).length!==pairs.length)return
 const record=evidence(state,pairs)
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
  const item=matches[0]?.noCountyGovernment,expected=evidence(state,pairs)
  if(matches.length!==1||!Number.isSafeInteger(matches[0].gaps)||matches[0].gaps<pairs.length||!item||item.source!==expected.source||
     item.governmentSource!==expected.governmentSource||
     item.year!==expected.year||item.reviewed!==expected.reviewed||!Array.isArray(item.areas)||
     item.areas.length!==pairs.length||!expected.areas.every(({code,name})=>
      item.areas.some(r=>r?.code===code&&r.name===name)))continue
  groups.push({state,...expected})
 }
 return groups
}

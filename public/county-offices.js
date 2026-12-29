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

// Connecticut OPM, County Equivalency Request, Attachment 1, p. 3.
// Check the crosswalk against ACS26 geography and the state register.
// The region is a statistical unit. A council is a separate lead for
// research, with no assumption about who purchases for member towns.
const regions=[
 ['09110','Capitol','Capitol Region'],
 ['09120','Greater Bridgeport','Connecticut Metropolitan'],
 ['09130','Lower Connecticut River Valley'],
 ['09140','Naugatuck Valley'],
 ['09150','Northeastern Connecticut'],
 ['09160','Northwest Hills'],
 ['09170','South Central Connecticut','South Central Regional'],
 ['09180','Southeastern Connecticut'],
 ['09190','Western Connecticut']
]
function planningEvidence(){
 return {
  source:'https://portal.ct.gov/SOTS/Register-Manual/Section-VII/Regional-Councils-of-Governments',
  geography:'https://tigerweb.geo.census.gov/tigerwebmain/Files/acs26/tigerweb_acs26_county_ct.html',
  reviewed:'2026-12-29',monitored:false,
  areas:regions.map(([code,name,council=name])=>({code,name:name+' Planning Region',council:council+' Council of Governments'}))
 }
}
export function planningGaps(state,rows){
 if(state!=='CT'||rows.length!==regions.length)return
 const expected=planningEvidence()
 if(expected.areas.every(({code,name})=>rows.some(r=>r.code===code&&r.name===name&&r.status==='gap'&&
   !r.sharedAuthority&&!r.feeds&&!r.countyGovernment)))return expected
}
export function councilGuide(report){
 if(report.vintage!==2026)return
 const matches=report.states.filter(r=>r.state==='CT'),ct=matches[0]
 if(matches.length!==1||ct.direct!==0||ct.current!==0||ct.gaps!==regions.length||
    ct.areas!==regions.length||ct.noCountyGovernment||ct.sharedAuthorities)return
 const actual=ct.planningCouncils,expected=planningEvidence()
 if(actual?.monitored!==false||actual.source!==expected.source||actual.geography!==expected.geography||
    actual.reviewed!==expected.reviewed||!Array.isArray(actual.areas)||actual.areas.length!==regions.length)return
 if(expected.areas.every(({code,name,council})=>actual.areas.some(r=>
   r?.code===code&&r.name===name&&r.council===council)))return expected
}

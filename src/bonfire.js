// DateClose has no offset. Reject calendar rollover before any legacy
// date display. This is not proof of the clock basis or a release gate.
export function closeStamp(value){
 if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d [0-2]\d:[0-5]\d:[0-5]\d$/.test(value))throw Error('layout')
 const iso=value.replace(' ','T')+'Z',d=new Date(iso)
 if(!Number.isFinite(+d)||d.toISOString()!==iso.slice(0,-1)+'.000Z')throw Error('layout')
 return d
}
export const transitUrl='https://transitchicago.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData'
export function transitProjects(data){
 const rows=data?.payload?.projects
 if(data?.success!==1||data.message!=='Success'||!rows||typeof rows!=='object'||
    (Array.isArray(rows)?rows.length!==0:!Object.keys(rows).length))throw Error('layout')
 for(const [id,row] of Object.entries(rows)){
  if(!/^[1-9]\d{0,14}$/.test(id)||row?.ProjectID!==id||row.ProjectStatusID!=='2'||
     row.ProjectSubStatusID!=='1'||row.ProjectVisibilityID!=='1'||
     ![row.ReferenceID,row.ProjectName].every(s=>typeof s==='string'&&s.trim()))throw Error('layout')
  closeStamp(row.DateClose)
 }
 return rows
}

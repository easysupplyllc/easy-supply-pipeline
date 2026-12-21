// The purchasing office links directly to this public tenant. New feed
// only. No inferred local time until the issuer confirms DateClose units.
export function sussexCode(b){
 if(b.key==='bfsussex'&&b.format==='bonfire'&&b.name==='Sussex County, NJ'&&
    b.fips==='34037'&&b.state==='NJ'&&b.limited===true&&b.shard===21&&
    b.referral==='https://www.sussex.nj.us/285/Purchasing'&&
    b.url==='https://sussex.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData')return b.fips
}
export function harfordCode(b){
 if(b.key==='bfharfordmd'&&b.format==='bonfire'&&b.name==='Harford County, MD'&&
    b.fips==='24025'&&b.state==='MD'&&b.limited===true&&b.shard===21&&
    b.referral==='https://harfordcountymd.gov/1540/Bid-Board-and-Results'&&
    b.url==='https://harfordcountymd.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData')return b.fips
}
export function checkCountyProjects(b,data){
 const harford=harfordCode(b)
 const p=data?.payload?.projects
 if(!(harford||sussexCode(b))||data.success!==1||data.message!=='Success'||!p||typeof p!=='object'||
    !data.payload.departments||typeof data.payload.departments!=='object'||
    (Array.isArray(p)?p.length!==0||!Array.isArray(data.payload.departments)||data.payload.departments.length!==0:!Object.keys(p).length))throw Error('layout')
 for(const [id,row] of Object.entries(p)){
  if(harford){
   const dept=row?.DepartmentID
   if(!/^[1-9]\d{0,14}$/.test(id)||typeof dept!=='string'||!/^[1-9]\d{0,14}$/.test(dept)||
      !Object.hasOwn(data.payload.departments,dept)||typeof data.payload.departments[dept]?.DepartmentName!=='string'||
      !data.payload.departments[dept].DepartmentName.trim()||!/^\d{2}-\d{3}$/.test(row.ReferenceID)||
      /cancel|withdraw|postpon|reopen|notice of award/i.test(row.ProjectName))throw Error('layout')
  }
  if(id!==row?.ProjectID||row.ProjectStatusID!=='2'||row.ProjectSubStatusID!=='1'||
     row.ProjectVisibilityID!=='1'||typeof row.ProjectName!=='string'||!row.ProjectName.trim()||
     typeof row.ReferenceID!=='string'||typeof row.DateClose!=='string'||[row.ProjectName,row.ReferenceID].some(s=>s.length>145||
      /[<>@]|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}/i.test(s))||
     !/^20\d\d-\d\d-\d\d [012]\d:[0-5]\d:[0-5]\d$/.test(row.DateClose)||
     !Number.isFinite(Date.parse(row.DateClose.replace(' ','T')+'Z'))||
     new Date(row.DateClose.replace(' ','T')+'Z').toISOString().slice(0,19)!==row.DateClose.replace(' ','T'))throw Error('layout')
 }
}

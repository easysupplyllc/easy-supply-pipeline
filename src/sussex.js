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
// Clarendon Procurement links this tenant. SCBO 71029 corroborated
// the public ID, department scope, title and reference. No offset basis.
export function clarendonCode(b){
 if(b.key==='bfclarendonsc'&&b.format==='bonfire'&&b.name==='Clarendon County, SC'&&
    b.fips==='45027'&&b.state==='SC'&&b.limited===true&&b.shard===21&&
    b.referral==='https://clarendoncountyprocurement.sc.gov/'&&
    b.url==='https://clarendoncountygov.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData')return b.fips
}
// Charleston's Contracts & Procurement office links to this tenant.
// Department names are absent. Require the observed ID on every row,
// and reconcile the short reference with any full number in the title.
export function charlestonCode(b){
 if(b.key==='bfcharlestonsc'&&b.format==='bonfire'&&b.name==='Charleston County, SC'&&
    b.fips==='45019'&&b.state==='SC'&&b.limited===true&&b.shard===21&&
    b.referral==='https://www.charlestoncounty.gov/departments/procurement/'&&
    b.url==='https://charlestoncounty.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData')return b.fips
}
// Purchasing explicitly refers public e-bid listings to this tenant.
// The county hard-copy table is separate. No timezone or packet claim.
export function hoodCode(b){
 if(b.key==='bfhoodtx'&&b.format==='bonfire'&&b.name==='Hood County, TX'&&
    b.fips==='48221'&&b.state==='TX'&&b.limited===true&&b.shard===21&&
    b.referral==='https://hoodcounty.texas.gov/departments/purchasing/bids.php'&&
    b.url==='https://co-hood-tx.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData')return b.fips
}
function charlestonProject(row){
 const ref=/^(?:(RFP|RFQ|IFB) )?(\d{4})(-\d{2}[A-Z])?$/.exec(row.ReferenceID)
 const prefix=/^(RFQ|IFB|RFP) No\. *(\d{4})(-\d{2}[A-Z]): +\S/.exec(row.ProjectName)
 if(!ref||row.DepartmentID!=='2663'||/cancel|withdraw|postpon|reopen|notice of award|addendum|re-?bid|[\x00-\x1f]/i.test(row.ProjectName))return false
 if(!prefix)return !!(ref[1]&&ref[3])&&!/^(?:RFQ|IFB|RFP)\b/i.test(row.ProjectName)
 return (!ref[1]||ref[1]===prefix[1])&&ref[2]===prefix[2]&&(!ref[3]||ref[3]===prefix[3])
}
export function checkCountyProjects(b,data){
 const hood=hoodCode(b)
 const charleston=charlestonCode(b)
 const clarendon=clarendonCode(b)
 const harford=harfordCode(b)
 const p=data?.payload?.projects
 if(!(hood||charleston||harford||clarendon||sussexCode(b))||data.success!==1||data.message!=='Success'||!p||typeof p!=='object'||
    !data.payload.departments||typeof data.payload.departments!=='object'||
    (Array.isArray(p)?p.length!==0||!Array.isArray(data.payload.departments)||data.payload.departments.length!==0:!Object.keys(p).length))throw Error('layout')
 // No verified empty response yet. A department change needs review.
 if(clarendon&&(Array.isArray(p)||Object.keys(data.payload.departments).length!==1||
    data.payload.departments['13429']?.DepartmentName!=='Procurement'))throw Error('layout')
 if((charleston||hood)&&(Array.isArray(p)||!Array.isArray(data.payload.departments)||data.payload.departments.length))throw Error('layout')
 for(const [id,row] of Object.entries(p)){
  if(hood&&(!/^[1-9]\d{0,14}$/.test(id)||row?.DepartmentID!=='10684'||
    !/^(?:RFQ|RFP|RFB)20\d\d-\d{2}$/.test(row.ReferenceID)||
    /cancel|withdraw|postpon|reopen|notice of award|addendum|re-?bid|[\x00-\x1f]/i.test(row.ProjectName)))throw Error('layout')
  if(charleston&&(!/^[1-9]\d{0,14}$/.test(id)||!row||!charlestonProject(row)))throw Error('layout')
  if(clarendon&&(!/^[1-9]\d{0,14}$/.test(id)||row?.DepartmentID!=='13429'||
     !/^(RFP|IFB|RFQ) 20\d\d-\d{3}$/.test(row.ReferenceID)||
     /cancel|withdraw|postpon|reopen|award/i.test(row.ProjectName)))throw Error('layout')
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

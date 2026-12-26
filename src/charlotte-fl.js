// Current Catalog includes closed contracts awaiting award. Only retain
// prospective dates, and never infer an actionable clock from the grid.
const catalog='https://purchasingbids.charlottecountyfl.gov/ContractsCatalogs'
export function charlotteCode(b){
 if(b.key==='county12015'&&b.fips==='12015'&&b.state==='FL'&&b.format==='charlotteFl'&&
  b.name==='Charlotte County, FL · Current Bid Catalog'&&b.limited===true&&
  b.url===catalog+'/GetContractData'&&b.site===catalog)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const day=ms=>new Date(ms).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
function documentLink(n,kind){
 return '<a href=\'/ContractsCatalogs/ShowDoc/'+n+'?tp='+kind+'\' TARGET="_blank" >'+n+'</a>'
}
export function charlotteFl(b,body,add,at){
 check(charlotteCode(b)&&body.length<450000)
 let data
 try{data=JSON.parse(body)}catch{throw Error('layout')}
 // Account for the ASP.NET serializer while rejecting duplicate keys.
 check(Array.isArray(data)&&data.length>0&&data.length<=300&&
  JSON.stringify(data)===body.trim().replace(/\\u(003c|003e|0027|0026)/gi,(_,n)=>String.fromCharCode(parseInt(n,16))).replaceAll('\\/','/'))
 const ids=new Set(),files=new Set(),rows=[],today=day(at)
 for(const r of data){
  check(r&&Object.keys(r).length===17&&typeof r.FileNo==='string'&&/^\d\d-\d{3}$/.test(r.FileNo)&&
   r.FileNumber10==='20'+r.FileNo.replace('-','0')&&!files.has(r.FileNo)&&
   Number.isSafeInteger(r.cid)&&r.cid>0&&r.cid<1e8&&!ids.has(r.cid)&&typeof r.DueDate==='string'&&
   /^\/Date\(\d{13}\)\/$/.test(r.DueDate)&&typeof r.ContractSpecialist==='string')
  ids.add(r.cid)
  files.add(r.FileNo)
  const stamp=Number(r.DueDate.slice(6,-2)),due=day(stamp)
  check(stamp%60000===0&&Math.abs(Number(due.slice(0,4))-Number(r.FileNumber10.slice(0,4)))<=1)
  if(due<today)continue
  check(stamp-Date.parse(at)<366*86400000&&r.bAwarded===false&&r.bcancelled===null&&r.DateCancelled===null&&
   r.RecNo===null&&r.ResNo===null&&r.SignNo===null&&['Quote','Proposal','Bid'].includes(r.Type))
  const base=r.FileNo.replace('-','')
  check(r.AdNo===documentLink(base+'1','D')&&r.NotNo===documentLink(base+'3','D')&&r.PackNo===documentLink(base+'2','D'))
  const changes=r.Addendum===null?[]:typeof r.Addendum==='string'?r.Addendum.split(','):null
  check(changes&&changes.length<=26&&changes.every((v,i)=>v===documentLink(base+'6'+String.fromCharCode(97+i),'A')))
  // Never copy contact fields, HTML or arbitrary document URLs into storage.
  check(typeof r.Description==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .,()#&'/-]{2,139}$/.test(r.Description)&&
   !/www\.|ignore |instructions|prompt|https?|\d{3}[ .-]?\d{3}[ .-]?\d{4}|cancel|award|withdraw|postpon|sole source|reopen|\bRFI\b/i.test(r.Description))
  rows.push([r.FileNo,r.Description.trim(),due,catalog+'/DetailsTabs/'+r.cid,b.name,null,
   JSON.stringify([r.cid,r.Type,stamp,changes.length])])
 }
 check(rows.length>0)
 for(const args of rows)add(...args)
}

// Offline validation of public county embeds only. Never execute page scripts,
// persist complete page data, follow project links or assume access to packets.
// node scripts/public-projects.mjs < issuer-embed.html
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {eastern} from '../src/markets.js'

const issuer='ontariocountyny'
const url='https://procurement.opengov.com/portal/embed/'+issuer+'/project-list?departmentId=all&status=all'
const fail=()=>{throw Error('Verify public project inventory')}
const text=v=>{
 if(typeof v!=='string'||!v.trim()||v.length>240||/[<>@]|https?:|www\.|instructions|prompt|ignore |\d{3}[ .-]\d{3}[ .-]\d{4}/i.test(v))fail()
 return v.trim().replace(/\s+/g,' ')
}
const instant=v=>{
 if(typeof v!=='string'||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)||
    !Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)fail()
 return v
}
const numeric=n=>Number.isSafeInteger(n)&&n>0
export function publicProjects(html){
 if(Buffer.byteLength(html)>2200000||
    !/<title[^>]*>County of Ontario Procurement Portal · RFP · RFQ · RFI<\/title>/.test(html))fail()
 // Extract only this JSON object, bounded by adjacent application keys.
 // Other portions of the page are not JSON.
 const marker='"govProjects":{"count":'
 const sections=html.split(marker)
 if(sections.length!==2||!sections[0].includes('<script>window.__data='))fail()
 const end=sections[1].indexOf(',"downloadFilePath":')
 if(end<0)fail()
 const {rows,count}=JSON.parse('{"count":'+sections[1].slice(0,end))
 if(!Array.isArray(rows)||!Number.isSafeInteger(count)||count<0||rows.length!==Math.min(count,10))fail()
 const seen=new Set(),projects=[]
 for(const r of rows){
  if(r.government?.code!==issuer||!numeric(r.id)||seen.has(r.id)||typeof r.status!=='string')fail()
  seen.add(r.id)
  if(['closed','pending','awarded','cancelled','canceled','draft'].includes(r.status))continue
  if(r.status!=='open'||[r.isPrivate,r.isPaused,r.comingSoon].some(x=>typeof x!=='boolean'))fail()
  if(r.isPrivate||r.isPaused||r.comingSoon||r.closedSubstatus||r.closeOutReason)continue
  const code=text(r.financialId),title=text(r.title)
  if(/^sole source\b/i.test(code)||/^sole source\b/i.test(title))continue
  const posted=instant(r.releaseProjectDate),deadline=instant(r.proposalDeadline)
  if(deadline<=posted||!Array.isArray(r.addendums)||r.addendums.length>100)fail()
  const amendments=r.addendums.map(a=>a.id)
  if(!amendments.every(numeric)||new Set(amendments).size!==amendments.length)fail()
  projects.push({id:r.id,code,title,posted,deadline,local:eastern(deadline),zone:'America/New_York',
   amendments:amendments.sort((a,b)=>a-b)})
 }
 return {url,limited:true,packetVerified:false,reportedAllStatuses:count,sampled:rows.length,projects}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(publicProjects(readFileSync(0,'utf8'))))

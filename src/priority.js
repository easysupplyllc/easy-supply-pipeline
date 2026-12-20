// Screening only. Preserve the trade score and the queue's separate action tiers.
// Keys are plan() fingerprints. Evidence is a dated observation, never clearance.
export const observations={
 c4a022022fe57c4272764f87:{
  day:'2026-12-20',sha256:'cd65d4f10238c96d43dda10865b2c7be6dae8bb0bf7acf30f81b38bfdd453849',
  locator:'IonWave Addendum 1, Notes and Bid Attachments',packet:'partial',response:'electronic',friction:['catalog','login']},
 d2ef4f99d53c19be314b9c4f:{
  day:'2026-12-20',sha256:'0a25a925b444504690f24ea82ccf6bc0955ffc37911cf7d8ea08d56a8c9a6b44',
  locator:'IonWave Addendum 1, Notes and Bid Attachments',packet:'partial',friction:['alternate samples']},
 c501607f5d4f52b27526b630:{
  day:'2026-12-20',sha256:'7a32fe97007e7ca31da190c53de95d300c0aeaf7917cee83a71b46d610196a72',
  locator:'IonWave Bid Documents, invitation requires login',packet:'restricted',friction:['catalog']},
 'b19a0297a45374dceabefa2c':{
  day:'2026-12-20',sha256:'812dbb348caf353e22065b0404bbd1ba620961d674e9c7125d07125630d37981',
  locator:'Iowa DAS Description and Documents/Attachments',packet:'listed',friction:['catalog']},
 bdbbad16d4ee62d72b6ae898:{
  day:'2026-12-20',sha256:'9eb11416604f623fc6bc3febdad00a2b11952bc9b18df895d579941a7f8e2abc',
  locator:'eMACS PDF pp. 2, 4–6. Both buyer attachments fetched. Line 1 P1–P4 subtotal only.',
  packet:'retrieved',response:'electronic',units:1625,uom:'EA',delivery:'2027-05-31',friction:['multiple destinations','login']}
}
const dayNumber=s=>{
 if(!/^\d{4}-\d\d-\d\d$/.test(s))return NaN
 const t=Date.parse(s)
 return Number.isFinite(t)&&new Date(t).toISOString().startsWith(s)?t/86400000:NaN
}
const penalties={catalog:10,login:5,'multiple destinations':6,'alternate samples':9,'mandatory samples':17,'site visit':25,bond:12}
export function priority(job,status,day,cache=observations){
 const factors={}
 let evidence
 if(job.type==='screen'){
  const e=cache[job.key],age=dayNumber(day)-dayNumber(e?.day)
  const days=dayNumber(job.due)-dayNumber(day)
  if(job.feed==='nyscr')factors.restricted=-22
  else if(['gc','syndication'].includes(job.feed))factors.indexOnly=-12
  else if(status!=='updated')factors.recheckFeed=-20
  else if(age>=0&&age<7&&/^[0-9a-f]{64}$/.test(e.sha256)&&e.locator&&days>=0){
   evidence=e
   if(e.packet==='retrieved')factors.publicFiles=24
   if(e.packet==='restricted')factors.restricted=-22
   if(e.packet==='partial')factors.partial=-4
   if(e.response==='electronic')factors.electronic=10
   if(e.response==='physical')factors.physical=-25
   const window=dayNumber(e.delivery)-dayNumber(job.due)
   if(Number.isFinite(window))factors.closeToDelivery=window>=90?10:window>=45?5:window<21?-18:0
   if(e.uom==='EA'&&Number.isSafeInteger(e.units)&&e.units>0)
    factors.volume=e.units>=10000?16:e.units>=1000?10:e.units<100?-8:0
   for(const k of new Set(e.friction))if(Object.hasOwn(penalties,k))factors[k]=-penalties[k]
  }
  if(days<2)factors.shortWindow=-15
 }
 const score=job.fit+Object.values(factors).reduce((a,b)=>a+b,0)
 return {score,factors,evidence}
}

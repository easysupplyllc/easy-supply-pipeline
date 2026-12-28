// A SmartBuy detail URL can be shared by different agencies. The exact
// pair is the identity. No page, including the newest, wins a disagreement.
export const esbdKey=(id,buyer)=>JSON.stringify([id,buyer])
export const esbdTime=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)?v:''
export function esbdDisputes(){
 const times=new Map()
 const observations=new Map()
 return {
  add(id,buyer,date,time){
   const key=esbdKey(id,buyer)
   if(!observations.has(key))observations.set(key,new Set())
   observations.get(key).add(date||'')
   // An older capture without a clock cannot settle a disagreement
   // or supply a second time. Multiple dates already require review.
   if(esbdTime(time)){
    if(!times.has(key))times.set(key,new Set())
    times.get(key).add(time)
   }
  },
  reportedTimes(key){return [...(times.get(key)||[])].sort()},
  conflicts(){
   const out=new Map()
   for(const [key,days] of observations)if(days.size>1||times.get(key)?.size>1)out.set(key,[...days].sort())
   return out
  }
 }
}
// Even a previously linked state detail does not establish the buyer.
// Keep the existing reviewed alias conditional on its exact day.
export function esbdRecord({id,buyer,due},records){
 const owners=records.filter(p=>p.code===id&&(p.agency===buyer||
  (id==='MAIN2729'&&buyer==='Texas agency E0920'&&p.agency==='Region 7 ESC'&&
   due&&p.due?.slice(0,10)===due)))
 if(owners.length===1)return owners[0]
}

// Compare one observation with one decision. A shared URL can flag a
// reassignment, but cannot grant ownership. A dispute can include the
// only day that establishes a reviewed alias on a different route.
export function esbdHold(i,p){
 const linked=i.href&&(p.url===i.href||p.links?.some(l=>l.url===i.href))
 if(!linked&&p.code!==i.id)return false
 const owner=esbdRecord(i,[p])
 const contested=i.esbdDates&&i.esbdDates.some(due=>esbdRecord({...i,due},[p]))
 // A missing listing day cannot confirm a dated decision.
 const mismatch=owner&&p.due&&p.due.slice(0,10)!==i.due
 return !!(linked&&!owner||contested||mismatch)
}

// A SmartBuy detail URL can be shared by different agencies. The exact
// pair is the identity. No page, including the newest, wins a disagreement.
export const esbdKey=(id,buyer)=>JSON.stringify([id,buyer])
export function esbdDisputes(){
 const observations=new Map()
 return {
  add(id,buyer,date){
   const key=esbdKey(id,buyer)
   if(!observations.has(key))observations.set(key,new Set())
   observations.get(key).add(date||'')
  },
  conflicts(){
   const out=new Map()
   for(const [key,days] of observations)if(days.size>1)out.set(key,[...days].sort())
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

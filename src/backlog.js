// Keep missing listings separate from live offers. Never interpret disappearance as a cancellation.
import {listingIdentity as identity} from '../public/notice-key.js'
export function retain(old,prior,current,at){
 const rows=new Map(),today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 for(const i of old?.items||[])rows.set(identity(i),i)
 for(const i of prior.items)if(i.kind==='Solicitation')rows.set(identity(i),{...i,missingSince:at})
 for(const i of current.items)if(i.kind==='Solicitation')rows.delete(identity(i))
 const items=[...rows.values()].filter(i=>i.due?i.due>=today:Date.parse(at)-Date.parse(i.missingSince)<7*86400000)
  .sort((a,b)=>b.missingSince.localeCompare(a.missingSince))
 const encoder=new TextEncoder()
 let bytes=0
 const kept=items.filter(i=>(bytes+=encoder.encode(JSON.stringify(i)).length+1)<96000)
 return {items:kept,overflow:items.length-kept.length}
}

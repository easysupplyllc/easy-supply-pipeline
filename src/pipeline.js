import {publicAsset} from './asset-lengths.js'
import original from './snapshot.json' with {type:'json'}
import current from './updates.json' with {type:'json'}

// Keep released documents and historical citations in the base. Only the delta changes.
export const byId=new Map(original.records.map(p=>[p.id,p]))
for(const [id,patch] of Object.entries(current.changes)){
 const existing=byId.get(id)||{lines:[],links:[],files:[],tasks:[]}
 const record={...existing,...patch,id}
 record.files=record.files.map(f=>publicAsset(id,f))
 // Readiness is derived from the review and its revision, never from a stage label.
 if(record.stage==='Ready to decide')record.stage='Active review'
 // Attached files already render in Documents. Only absolute buyer links belong in Sources.
 record.links=record.links.filter(link=>!record.files.some(f=>f.path===link.url&&f.path.startsWith('/files/')))
 byId.set(id,record)
}
const {version,asOf}=current
export const snapshot={version,asOf,records:[...byId.values()]}
export const index={version,asOf,records:snapshot.records.map(p=>{
 const {id,agency,code,name,stage,rank,due,local,strict,uncertain,action,owner,basis,detail,next,milestone,comparison,route,blocker,revision,review,parked}=p
 return {id,agency,code,name,stage,rank,due,local,strict,uncertain,action,owner,basis,detail,next,milestone,comparison,route,blocker,revision,review,parked,fileCount:p.files.length}
})}

import {withHistory} from './asset-history.js'
import {eventView} from './event-view.js'
import {projectAssets} from './screen-assets.js'
import original from './snapshot.json' with {type:'json'}
import current from './updates.json' with {type:'json'}

// Keep released documents and historical citations in the base. Only the delta changes.
export const byId=new Map(original.records.map(p=>[p.id,p]))
for(const [id,patch] of Object.entries(current.changes)){
 const existing=byId.get(id)||{lines:[],links:[],files:[],tasks:[]}
 const record={...existing,...patch,id}
 if(Object.hasOwn(record,"externalDocuments"))throw Error("Unexpected external documents for "+id)
 Object.assign(record,projectAssets(record))
 // Readiness is derived from the review and its revision, never from a stage label.
 if(record.stage==='Ready to decide')record.stage='Active review'
 // Attached files already render in Documents. Only absolute buyer links belong in Sources.
 record.links=record.links.filter(link=>!record.files.some(f=>f.path===link.url&&f.path.startsWith('/files/')))
 byId.set(id,record)
}
if(byId.has('ES-061'))byId.set('ES-061',withHistory(byId.get('ES-061'),byId.get('ES-082'),current.deliveries))
const {version,asOf}=current
export const snapshot={version,asOf,records:[...byId.values()]}
// Keep the full snapshot for auditing and independent source checks.
import priority from './priority-order.json' with {type:'json'}
const positions=new Map(priority.order.map((e,i)=>[e.id,{...e,rank:i+1}]))
const view=eventView(snapshot)
export const projects={...view,records:view.records.map(p=>{
 const e=positions.get(p.id)
 const current=e&&priority.version<=version&&e.code===p.code&&e.due===p.due&&e.revision===(p.revision??null)
 return {...p,rank:current?e.rank:null}
})}
export const projectById=new Map(projects.records.map(p=>[p.id,p]))
function summary(p){
 const {id,agency,code,name,stage,rank,due,local,strict,uncertain,action,owner,basis,detail,next,milestone,comparison,route,blocker,revision,review,parked}=p
 return {screenPeers:p.screenPeers,archiveOf:p.archiveOf,archivedProjects:p.archivedProjects,relatedProjects:p.relatedProjects,groupedUnder:p.groupedUnder,id,agency,code,name,stage,rank,due,local,strict,uncertain,action,owner,basis,detail,next,milestone,comparison,route,blocker,revision,review,parked,fileCount:p.files.length}
}
export const index={version,asOf,records:projects.records.map(summary)}

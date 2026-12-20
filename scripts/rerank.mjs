// Indexes refer to the immutable work snapshot. Never emit private observations.
import {readFileSync} from 'node:fs'
import {priority} from '../src/priority.js'
const {day,entries}=JSON.parse(readFileSync(0,'utf8'))
const screens=entries.map(({index,job,hold,record,revision})=>{
 const cache=hold?{}:record?{[job.key]:record}:undefined
 const {score,factors,evidence}=priority(job,hold==='recheck feed'?'failed':'updated',day,cache)
 return {index,key:job.key,score,factors,hold,revision,
  basis:evidence?(record?'local':'public'):'unverified'}
})
screens.sort((a,b)=>b.score-a.score||a.index-b.index)
console.log(JSON.stringify(screens))

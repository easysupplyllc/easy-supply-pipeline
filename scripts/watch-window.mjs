// Offline, private snapshots only. Compare individual target observations,
// never assume a scheduled fetch, continuous coverage or release authority.
import {createHash} from 'node:crypto'
import {requiresReview} from '../src/market-watch.js'

const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const valid=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
function check(ok){if(!ok)throw Error('Invalid private watch checkpoint')}
function unpack(w){
 check(w&&valid(w.at)&&Array.isArray(w.rows)&&w.digest===digest([w.at,w.rows]))
 const rows=new Map()
 for(const row of w.rows){
  check(Array.isArray(row)&&row.length===3)
  const [id,checked,state]=row
  check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)&&!rows.has(id)&&
   ['missing','review','fresh'].includes(state)&&
   (checked===null?state!=='fresh':state!=='missing'&&valid(checked)&&checked<=w.at))
  rows.set(id,{checked,state})
 }
 return rows
}

export function watchWindow(at,pairs,prior){
 const rows=pairs.map(([target,r])=>[
  digest([target.id,target.revision,target.url,target.kind??null,target.n]),
  r?.checked??null,!r?'missing':requiresReview(r,Date.parse(at))?'review':'fresh'
 ]).sort(([a],[b])=>a.localeCompare(b))
 const window={at,rows,digest:digest([at,rows])}
 const current=unpack(window)
 if(prior===undefined)return {window}
 const before=unpack(prior)
 check(at>prior.at)
 const delta={added:0,removed:0,paired:0,enteredReview:0,stillHeld:0,leftReview:0,
  newerChecks:0,regressed:0,missing:0}
 for(const [id,r] of current){
  if(r.state==='missing')delta.missing++
  const old=before.get(id)
  if(!old){delta.added++;continue}
  before.delete(id)
  delta.paired++
  if(old.state==='fresh'&&r.state!=='fresh')delta.enteredReview++
  if(old.state!=='fresh'){
   if(r.state==='fresh')delta.leftReview++
   else delta.stillHeld++
  }
  // A newly surfaced baseline, revision or retry with no successful
  // check after the previous capture does not earn an observation.
  if(r.state==='fresh'&&r.checked>prior.at)delta.newerChecks++
  if(old.checked&&(!r.checked||r.checked<old.checked))delta.regressed++
 }
 delta.removed=before.size
 return {window,delta}
}

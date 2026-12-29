// Offline, private snapshots only. Compare individual target observations,
// never assume a scheduled fetch, continuous coverage or release authority.
import {createHash} from 'node:crypto'
import {requiresReview} from '../src/market-watch.js'

const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const valid=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
function check(ok){if(!ok)throw Error('Invalid private watch checkpoint')}
// Success stamps are retained on retries. An older success can
// carry an even older change, but a failed attempt cannot create
// either one. Legacy baselines may have no attempt field.
export function validateObservation(row,at){
 if(row==null)return
 if(row.failed===false)check(row.checked!=null)
 const {checked,attempted,changed}=row
 for(const t of [checked,attempted,changed])if(t!=null)check(valid(t)&&t<=at)
 if(changed!=null)check(checked!=null&&changed<=checked)
 if(attempted!=null&&checked!=null)
  check(row.failed===true?checked<=attempted:checked===attempted)
}
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
// Preserve the original digest for checkpoints predating the envelope.
// A missing stamp can never erase a previously observed write time.
const seal=({at,rows,attempted})=>digest(attempted===undefined?[at,rows]:[at,rows,attempted])
function unpack(w){
 check(w&&valid(w.at)&&Array.isArray(w.rows)&&w.digest===seal(w))
 if(w.attempted!==undefined)check(valid(w.attempted)&&w.attempted<=w.at)
 const rows=new Map()
 for(const row of w.rows){
  // The previous checkpoint format lacks fingerprints. Its times
  // still compare, but it cannot establish continuity of content.
  check(Array.isArray(row)&&(row.length===3||row.length===5||row.length===6))
  const [id,checked,state,proof,quarantine,priorProof]=row
  if(row.length>=5)check((proof===null||hex(proof))&&typeof quarantine==='boolean'&&
   (!quarantine||state!=='fresh')&&(state!=='missing'||proof===null))
  if(row.length===6)check(hex(priorProof)&&proof===null&&quarantine&&state==='review'&&valid(checked))
  check(hex(id)&&!rows.has(id)&&
   ['missing','review','fresh'].includes(state)&&
   (checked===null?state!=='fresh':state!=='missing'&&valid(checked)&&checked<=w.at))
  rows.set(id,{checked,state,proof,quarantine,priorProof})
 }
 return rows
}

export function watchWindow(at,pairs,prior,attempted){
 const before=prior===undefined?null:unpack(prior)
 if(before)check(at>prior.at)
 if(attempted===undefined)attempted=prior?.attempted
 else check(valid(attempted)&&attempted<=at&&
  (prior?.attempted===undefined||attempted>=prior.attempted))
 const evidence={sameCheckChanges:0,quarantined:0,failedPastThreshold:0,noTimestamp:0}
 const now=Date.parse(at)
 const rows=pairs.map(([target,r])=>{
  const id=digest([target.id,target.revision,target.url,target.kind??null,target.n])
  // Even a hashless retry may carry identity fields. Do not move it
  // between projects, revisions or slots that share a public URL.
  check(r==null||typeof r==='object'&&!Array.isArray(r))
  for(const field of ['id','revision','url','n','kind'])
   check(r?.[field]===undefined||r[field]===target[field])
  const old=before?.get(id),checked=r?.checked??null
  validateObservation(r,at)
  check(r?.hash==null||hex(r.hash))
  const proof=r?.hash?digest([id,r.hash]):null
  // A timestamp-only retry may omit the target kind. Keep the
  // configured age limit and reject a contradictory echo.
  if(r&&!checked)evidence.noTimestamp++
  if(r?.failed&&checked&&requiresReview({checked,kind:target.kind},now))evidence.failedPastThreshold++
  // A retry may preserve an older success. Different bytes at that
  // same instant are inconsistent. Keep the offline warning across
  // repeated reads and failures until a new successful observation.
  // A failed retry can omit the hash but retain the check time.
  // Keep just that target's earlier digest for comparison. Never
  // report it as current evidence or carry it to a different check.
  const priorProof=checked&&old?.checked===checked?(old.proof??old.priorProof):null
  const conflict=!!(priorProof&&proof&&priorProof!==proof)
  if(conflict)evidence.sameCheckChanges++
  const review=requiresReview(r&&{...r,kind:target.kind},now)
  // Losing an established fingerprint breaks continuity even if
  // the old timestamp later returns with apparently fresh bytes.
  const lost=old?.checked&&old.proof&&(!proof||!checked||checked<old.checked)
  const quarantine=conflict||!!lost||!!(old?.quarantine&&(review||!proof||!checked||checked<=prior.at))
  if(quarantine)evidence.quarantined++
  const row=[id,checked,!r?'missing':review||quarantine?'review':'fresh',proof,quarantine]
  if(!proof&&quarantine&&priorProof)row.push(priorProof)
  return row
 }).sort(([a],[b])=>a.localeCompare(b))
 const window={at,rows,...(attempted!==undefined?{attempted}:{})}
 window.digest=seal(window)
 const current=unpack(window)
 if(!before)return {window,evidence}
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
  if(old.checked&&r.state==='fresh'&&r.checked>prior.at)delta.newerChecks++
  if(old.checked&&(!r.checked||r.checked<old.checked))delta.regressed++
 }
 delta.removed=before.size
 return {window,delta,evidence}
}

// Private, offline sampling for /api/jurisdictions?state=XX projection
// checks. Dates mean a matching replay, never an issuer observation.
// No requests, scheduling, coverage credit or production state changes.
import {jurisdictionReport} from '../src/jurisdictions.js'
import {replayCoverage} from './replay-coverage.mjs'
import {isDeepStrictEqual as same} from 'node:util'

const {vintage,states}=jurisdictionReport([])
const keys=states.map(s=>s.state).sort()
const shared=states.filter(s=>s.sharedAuthorities?.length).map(s=>s.state).sort()
const stamp=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
function check(ok){if(!ok)throw Error('Verify jurisdiction replay')}
function history(prior){
 if(prior===undefined)return {}
 check(prior?.vintage===vintage&&stamp(prior.at)&&prior.checked&&Object.getPrototypeOf(prior.checked)===Object.prototype)
 const entries=Object.entries(prior.checked)
 check(entries.some(([,t])=>t===prior.at))
 for(const [k,t] of entries)check(keys.includes(k)&&stamp(t)&&t<=prior.at)
 return {...prior.checked}
}

// Always inspect shared authorities. Leave at least half the sample
// to the oldest remaining states even when the same changes recur.
export function detailSample(prior,affected=[]){
 const checked=history(prior)
 check(Array.isArray(affected)&&affected.every(k=>keys.includes(k)))
 const oldest=(a,b)=>(checked[a]??'').localeCompare(checked[b]??'')||a.localeCompare(b)
 const fixed=new Set(shared)
 for(const k of [...affected].sort(oldest))if(fixed.size<6)fixed.add(k)
 return [...fixed,...keys.filter(k=>!fixed.has(k)).sort(oldest)].slice(0,12)
}

export function detailWindow(at,prior,coverage,markets,geography,...details){
 const checked=history(prior)
 check(stamp(at)&&(!prior||at>prior.at)&&details.length)
 const audit=replayCoverage(coverage,markets,geography,...details)
 for(const key of ['missing','moved','extra','scopeChanged','configured','delta','sharedChanged','structureChanged','portalChanged','qualityChanged'])
  check(audit[key].length===0)
 check(!audit.scopeTextChanged&&!audit.qualityTotalsChanged&&!audit.sharedTotalsChanged&&same(audit.before,audit.replay))
 for(const r of audit.detail){
  check(!r.changed.length&&!r.sharedChanged&&!r.scopeChanged&&!r.portalChanged&&!r.totalsChanged&&!r.qualityChanged)
  checked[r.state]=at
 }
 return {window:{vintage,at,checked},detailCoverage:audit.detailCoverage}
}

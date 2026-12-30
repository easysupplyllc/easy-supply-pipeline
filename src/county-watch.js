// Match only the field reported as buyer. A geographic match on a shared
// listing never creates a source, receipt, authority or decision.
import counties from './counties.json' with {type:'json'}
import {countyFeeds} from './jurisdictions.js'
import {countyStructure} from '../public/county-offices.js'

const direct=new Map(),buyers=new Map()
const norm=s=>s.trim().toLowerCase().replace(/\./g,'').replace(/\s+/g,' ')
for(const [code,keys] of countyFeeds)for(const key of keys)direct.set(key,code)
for(const [state,areas] of Object.entries(counties)){
 const structure=countyStructure(state,areas.map(([code,name])=>({code,name,status:'gap'})))
 const skip=new Set(structure?.areas.map(r=>r.code))
 for(const [code,name] of areas){
  if(skip.has(code)||/ (Census Area|Planning Region)$/.test(name))continue
  const aliases=[name]
  const m=name.match(/^(.+) (County|Parish|city|Borough|Municipality)$/)
  if(m&&!m[1].endsWith(' City and'))aliases.push(m[2]+' of '+m[1])
  if(name.endsWith(' County'))aliases.push(name+' Board of County Commissioners','Board of County Commissioners of '+name)
  for(const alias of aliases){
   const key=state+':'+norm(alias)
   buyers.set(key,buyers.has(key)&&buyers.get(key)!==code?null:code)
  }
 }
}
export function countyBuyerCode(state,buyer){
 if(typeof buyer!=='string'||buyer.length>160||!/^[A-Z]{2}$/.test(state))return
 const suffix=buyer.trim().match(/,\s*([a-z]{2})$/i)
 if(suffix&&suffix[1].toUpperCase()!==state)return
 return buyers.get(state+':'+norm(suffix?buyer.trim().slice(0,suffix.index):buyer))||undefined
}
export function countyFields(b){
 if(b.initial||b.stale||b.platform==='GovernmentContracts.us'||b.key==='gc')return {}
 const code=direct.get(b.key)
 if(code)return {county:code}
 const matches=[]
 for(const [i,row] of b.rows.entries()){
  const state=row[9]||b.state
  if(row[6]||!row[3]||!/^https:\/\//i.test(row[4])||
     (b.state&&b.state!=='US'&&state!==b.state)||
     (b.key.startsWith('deadline')&&b.key!=='deadline'+state))continue
  const fips=countyBuyerCode(state,row[2])
  if(fips)matches.push([i,fips,countyFeeds.has(fips)?'shared':'gap'])
 }
 return matches.length?{countyMatches:matches}:{}
}

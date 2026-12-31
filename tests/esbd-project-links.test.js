import test from 'node:test'
import assert from 'node:assert/strict'
import {deadlineSources} from '../public/markets.js'

const href='https://www.txsmartbuy.gov/esbd/TEST123'
const job={feed:'tx',type:'recheck',project:'ES-X',href}

test('tracked Texas rechecks keep a direct issuer link when the heading opens the project',()=>{
 for(const type of ['recheck','missing']){
  for(const esbdLinks of [undefined,[{href}],[{href,retained:true},{href}],[{href},{href,retained:true}]]){
   const input={...job,type,esbdLinks}
   const html=deadlineSources(input)
   if(type==='missing')assert.match(html,/Check prior Texas listing/)
   assert.equal(html.match(/href=/g)?.length,1)
   assert.match(html,/href="https:\/\/www\.txsmartbuy\.gov\/esbd\/TEST123".*>TEST123<\/a>/)
   assert.doesNotMatch(html,/Last saved copy|rechecked after|verify zone/)
   assert.equal(deadlineSources({...input,project:undefined}),'')
  }
 }
})

test('observed Texas routes take precedence over a tracked headline after loss and recovery',()=>{
 const lost={...job,esbdLinks:[],esbdUnlinked:[{outsideFilter:true,retained:true,esbdTime:'00:00'}]}
 assert.match(deadlineSources(lost),/Detail link unavailable.*00:00.*Outside product filter.*Last saved copy/)
 assert.doesNotMatch(deadlineSources(lost),/href=/)
 assert.equal(deadlineSources({...lost,esbdLinks:undefined}),deadlineSources(lost))
 const other=href+'-other'
 const returned=deadlineSources({...job,esbdLinks:[{href:other,recovered:true,retained:true,esbdTime:'09:00'}]})
 assert.match(returned,/TEST123-other.*09:00.*Previously rechecked.*Last saved copy/)
 assert.doesNotMatch(returned,/TEST123"/)
})

test('a tracked link fallback requires a Texas detail and a listing job',()=>{
 for(const href of ['','https://www.txsmartbuy.gov/esbd/?page=1','https://www.txsmartbuy.gov.other.test/esbd/TEST123','https://other.test/','https://www.txsmartbuy.gov/esbd/']){
  assert.equal(deadlineSources({...job,href}),'')
 }
 assert.equal(deadlineSources({...job,feed:'other'}),'')
 assert.equal(deadlineSources({...job,type:'check source'}),'')
})

test('the queue separates a historical Texas clock from the headline across worker versions',async t=>{
 const {mount}=await import('../public/markets.js')
 const {location,fetch}=globalThis
 t.after(()=>{
  globalThis.fetch=fetch
  if(location===undefined)delete globalThis.location
  else globalThis.location=location
 })
 globalThis.location={hash:''}
 const review={known:[],expiry:[],repeated:[],updates:[],decisionsAvailable:true}
 const root={isConnected:true,querySelector:()=>null}
 const old={...job,type:'missing',due:'2027-01-09',label:'Bags',esbdTime:'10:00'}
 const row={href,due:old.due,esbdTime:'10:00',prior:true,absentOn:'2026-12-28'}
 for(const listing of [old,{...old,esbdHistory:[row]},{...old,project:undefined,esbdHistory:[row]}]){
  const work={version:1,jobs:[listing],total:1,rows:1,issues:[]}
  globalThis.fetch=async path=>Response.json({
   '/api/markets':{version:1,groups:[],sources:[],review},'/api/market-watch':{},
   '/api/work/all':work,'/api/coverage':[]
  }[path])
  await mount(root,[{id:job.project}])
  const small=root.innerHTML.match(/<small>(.*?)<\/small>/)[1]
  assert.match(small,/Verify prior Texas listing.*Prior date.*Jan 9, 2027/)
  assert.doesNotMatch(small,/10:00|No longer listed/)
  assert.match(root.innerHTML,/href="https:\/\/www\.txsmartbuy\.gov\/esbd\/TEST123"/)
  if(listing.esbdHistory)assert.match(root.innerHTML,/10:00 .*Prior listing.*Dec 28, 2026 UTC/)
 }
 const bad={...row,absentOn:'2026-12-32<img>',href:'https://other.test/TEST',esbdTime:'10:65'}
 const html=deadlineSources({...old,esbdHistory:[bad]})
 assert.doesNotMatch(html,/other\.test|<img>|10:65|Missing from page|href=/)
 assert.match(html,/Prior listing.*Detail link unavailable/)
})

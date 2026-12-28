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

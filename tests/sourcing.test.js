import test from 'node:test'
import assert from 'node:assert/strict'
import {sourcing,compare,screenDelivery} from '../public/sourcing.js'
import {index} from '../src/pipeline.js'
const get=id=>index.records.find(p=>p.id===id)
test('delivery is distinct from bid deadline and stale revisions lose assertions',()=>{
 const p=get('ES-055')
 assert.equal(sourcing(p).gap,30)
 assert.match(compare(sourcing(p),[3,12,10,2]),/3 days to spare/)
 assert.match(compare(sourcing(p),[3,22,10,2]),/7 days late/)
 assert.match(compare(sourcing(p),[3,'',10,2]),/Enter all/)
 assert.equal(sourcing({...p,revision:'other'}).gap,null)
 assert.equal(sourcing(get('ES-065')).gap,null)
 assert.match(sourcing(get('ES-056')).origin,/U.S. production only/)
 assert.match(sourcing(get('ES-068')).origin,/25,000/)
 assert.match(sourcing(get('ES-071')).origin,/Conditional/)
 assert.match(sourcing(get('ES-086')).timing,/No-go/)
 assert.equal(sourcing(get('ES-054')).gap,null)
 assert.equal(sourcing(get('ES-011')).timing,'Order by 2027-01-15')
})
test('one-week rule never mistakes samples or bid submission for delivery',()=>{
 for(const clause of ['Delivery within one week of order','Delivery within seven (7) calendar days after purchase order','Delivered within 5 business days from PO']){
  const p={id:'ES-999',revision:'x',review:{version:'x',delivery:clause}}
  assert.match(sourcing(p).timing,/No-go/)
 }
 for(const clause of ['Sample delivery within 5 days of order','Delivery within 5 days of shipping notice','Bid within 2 days of order','Delivery within 7 days after order unless approved'])
  assert.deepEqual(screenDelivery(clause),{})
})
test('order screening returns only the displayed clause and retains the exact trigger',()=>{
 const window='FOB delivered within 30 calendar days of order receipt'
 assert.deepEqual(screenDelivery('  '+window+'. '),{days:30,window})
 assert.deepEqual(screenDelivery('Delivery within two weeks from PO'),{})
 assert.deepEqual(screenDelivery('Delivery required within 2 weeks after receipt of the purchase order.'),{
  days:14,window:'Delivery required within 2 weeks after receipt of the purchase order'})
 const p={id:'ES-999',revision:'R2',review:{version:'R2',delivery:'Delivery within 5 working days after each PO'}}
 assert.equal(sourcing(p).stop,true)
 assert.equal(sourcing({...p,revision:'R3'}).gap,null)
 assert.equal(sourcing({...p,revision:'R3'}).timing,'Verify timing')
 for(const record of index.records)assert.equal(typeof sourcing(record).window,'string')
})
test('negated, conflicting and non-order clocks cannot create a rush hold or spare days',()=>{
 for(const delivery of [
  'No delivery within 5 days of PO is required','Delivery within 7 days after order cancellation',
  'Delivery within 7 days of PO or 30 days after approval','Delivery within 5 days of PO if stocked',
  'Delivery within 5 days of PO. Exceptions apply.','Delivery within 30 days of order receipt, 12-day default.',
  'Delivery within seven (8) days of PO','Delivery within 53 weeks of order',
  'Delivery within 1 business week of PO','Delivery within 5 days after the the order',
  'Delivery within 5 days after receipt of receipt of order','Delivery within 2 days from PO. Delivery within 6 days from PO.',
  'Delivery within 5 days of order?','Delivery within 0 days of PO',null,{},42
 ]){
  const t=sourcing({id:'ES-999',revision:'R',review:{version:'R',delivery}})
  assert.equal(t.timing,'Verify timing',String(delivery))
  assert.equal(t.gap,null)
  assert.doesNotMatch(compare(t,[2,2,2,2]),/spare|late|No-go/)
 }
})
test('lead estimates require four explicit whole numbers',()=>{
 for(const x of [null,true,false,'  ','1e2','0x10','1.0',-1,1000,[]])
  assert.match(compare({days:30},[3,x,3,0]),/Enter all/)
 for(const xs of [Array(4),undefined,'1234'])assert.match(compare({days:30},xs),/Enter all/)
 assert.match(compare({days:30},['3','00',3,0]),/24 days to spare/)
})

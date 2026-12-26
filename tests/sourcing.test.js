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

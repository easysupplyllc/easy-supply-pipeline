import test from 'node:test'
import assert from 'node:assert/strict'
import {purchase,history} from '../scripts/history.mjs'
import {vaLink} from '../src/opportunities.js'
const row={'Order_#':'PO-1',Order_Line_Number:'1',Entity_Description:'Example buyer','NIGP_#':'03778',
 Item_Description:'Tote bags. Freight included. contact@example.org',Unit_of_Measure:'CS',Order_Status:'Ordered',
 Ordered_Date:'2026-12-15',Quantity_Ordered:'100',Unit_Price:'3.0100',Line_Total:'301.00'}
function body(patch={},result={}){
 return Buffer.from(JSON.stringify({success:true,result:{resource_id:new URL(vaLink({id:'PO-1',line:'1'})).searchParams.get('resource_id'),
  total:1,total_was_estimated:false,records:[{...row,...patch}],filters:{'Order_#':'PO-1',Order_Line_Number:'1'},...result}}))
}
const shared={buyer:'Example buyer',sku:'private SKU',revision:'r1',destination:'private depot',asOf:'2026-12-20',
 buyerPack:2,buyerUom:'pair',release:150,verified:true,currency:'USD',delivered:true}
const mapping={...shared,eachPerUnit:3,unit:'CS',quantity:100,hash:purchase(body()).hash,
 specEvidence:'private drawing',packEvidence:'private review',deliveryEvidence:'private terms'}
const reference={...shared,kind:'competitive',evidence:'separate quote',hash:'b'.repeat(64),cents:200}
test('normalize only exact quantities without assigning an incumbent, revenue, ceiling or win',()=>{
 const x=history(body(),{mapping,reference})
 assert.equal(x.status,'compared')
 assert.equal(x.order.competitive,false)
 assert.equal(x.order.guaranteedEach,null)
 assert.equal(x.order.incumbent,null)
 assert.deepEqual(x.perBuyerUnit,{centsNumerator:602,denominator:3})
 assert.deepEqual(x.currentMinusHistory,{centsNumerator:-2,denominator:3})
 assert.equal(x.varianceBpsTowardZero,-33)
 assert.doesNotMatch(JSON.stringify(x),/private|contact|@/)
})
test('changed source, pack, destination, fee-only lines and unrelated current prices stay separate',()=>{
 for(const p of [{Quantity_Ordered:'1e2'},{Unit_Price:'3.01001'},{Line_Total:'301.001'},
  {Order_Status:'Canceled'},{Item_Description:'Shipping'},{Ordered_Date:'2026-02-30'}])
  assert.throws(()=>purchase(body(p)))
 for(const r of [{total:2},{total_was_estimated:true},{filters:{}},{resource_id:'other'},{records:[row,row]}])
  assert.throws(()=>purchase(body({},r)))
 for(const p of [{hash:'a'.repeat(64)},{deliveryEvidence:''},{eachPerUnit:4},{unit:'EA'},{release:50},
  {asOf:'2026-12-01'},{delivered:false},{verified:false}])
  assert.equal(history(body(),{mapping:{...mapping,...p},reference}).perBuyerUnit,undefined)
 for(const p of [{hash:mapping.hash},{kind:'ceiling'},{kind:'historical'},{kind:'nonexclusive'},{buyerPack:1},
  {revision:'new'},{destination:'other'},{buyer:'other'},{sku:'other'},{delivered:false}])
  assert.equal(history(body(),{mapping,reference:{...reference,...p}}).status,'verify competitive reference')
 const extra=body({Item_Description:'Tote bags. Freight additional'})
 assert.equal(history(extra,{mapping:{...mapping,hash:purchase(extra).hash},reference}).status,'verify delivered equivalence')
})

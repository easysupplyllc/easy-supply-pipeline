import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expiredBid } from '../public/cutoff.js'
const before=Date.parse('2026-12-23T22:00:00Z')-1
const at=before+1
const record={stage:'Active review',due:'2026-12-23T17:00:00-05:00',uncertain:false}
test('archive known past cutoff at the exact instant, but reopen for a confirmed extension',()=>{
 assert.equal(expiredBid(record,before),false)
 assert.equal(expiredBid(record,at),true)
 assert.equal(expiredBid({...record,due:'2026-12-30T17:00:00-05:00'},at),false)
 for(const stage of ['Research hold','Ready to decide','Sourcing','Preparing','Do not pursue'])assert.equal(expiredBid({...record,stage},at),true)
})
test('do not archive ambiguous cutoffs or overwrite terminal outcomes or submitted bids',()=>{
 for(const patch of [{uncertain:true},{due:''},{due:'2026-12-23'},{due:'2026-12-23T14:00:00-08:00'},{due:'2026-11-01T01:30'}])assert.equal(expiredBid({...record,...patch},at),false)
 for(const stage of ['Submitted','Won','Lost','No bid','Screened out','Canceled','RFI only','Archived duplicate'])assert.equal(expiredBid({...record,stage},at),false)
})

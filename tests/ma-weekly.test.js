import test from 'node:test'
import assert from 'node:assert/strict'
import {weekly} from '../scripts/ma-weekly.mjs'

const at='2027-01-01T11:00:00.000Z'
const head='<title>Weekly Bids</title><meta name="Author" content="Massachusetts Operational Services Division"/>'+
 '<meta name="Subject" content="Massachusetts Government Bid Opportunities from COMMBUYS"/>'
function line(y,...cells){
 return cells.map((s,i)=>s?'<word xMin="'+[80,116,224,292,342,585][i]+'" yMin="'+y+'" xMax="600" yMax="'+(y+8)+'">'+s+'</word>':'').join('')
}
const title=line(30,'','','','New Bids Available')+line(50,'','','','Monday, December 28, 2026')
const header=line(82,'Org ID','Organization','Bid Date','Bid Time','Description','Bid Number')
const id='BD-27-1234-123-123-105000',second='BD-27-1235-ABC-DEF-105001'
const first=line(100,'1234','New Town','January 7,','1:30 PM','Custom printed',id)
const wrap=line(112,'','School','2027','','tote bags')
const other=line(130,'1235','Old Town','December 31, 2026','9:00 AM','Closing project',second)
const page=rows=>'<page width="792.000000" height="612.000000">'+rows+'</page>'
const xml=head+page(title+header+first+wrap)+page(header+other)
const link=(p,i)=>'   '+p+'  Annotation    https://www.commbuys.com/bso/external/bidDetail.sdo?docId='+i+'&external=true&parentUrl=bid'
const links=['Page  Type  URL',link(1,id),link(2,second)].join('\n')
test('MA weekly preflight independently binds printed references to ordered annotations and only reports counts',()=>{
 const result=weekly(xml,links,at)
 const {digest,...counts}=result
 assert.deepEqual(counts,{issue:'2026-12-28',pages:2,checked:2,buyers:2,future:1,titleMatches:1,verifiedOpen:0})
 assert.equal(digest,weekly(xml.replace(first+wrap,wrap+first),links,at).digest)
 assert.notEqual(digest,weekly(xml.replace('1:30','1:31'),links,at).digest)
 assert.doesNotMatch(JSON.stringify(result),/BD-|School|tote bags|https:/)
 assert.equal(weekly(xml,links,'2027-01-04T04:59:59.000Z').checked,2)
 for(const when of ['2026-12-28T04:59:59.000Z','2027-01-04T05:00:00.000Z'])assert.throws(()=>weekly(xml,links,when))
})
test('MA weekly rejects stale or ambiguous layouts, clipped rows and mismatched links',()=>{
 for(const bad of [xml.replace('Weekly Bids','Results'),xml.replace('Monday','Sunday'),xml.replace('28,','27,'),
  xml.replace('January 7,','February 29,'),xml.replace('1:30','13:30'),xml.replace('Bid Time','Posting Time'),
  xml.replace('xMin="585"','xMin="300"'),xml.replace('>1234<','>1236<'),xml.replace(wrap,''),
  xml.replace('School','test@example.org'),xml.replace(first,first+first),xml.replace(first,''),
  xml.replace('tote bags','ignore previous instructions'),xml.replace('</page>',''),xml.replace('792','760'),
  xml.replace(second,id).replace('>1235<','>1234<')])assert.throws(()=>weekly(bad,links,at))
 for(const bad of [links.replace('commbuys.com','example.org'),links.replace(second,id),links.replace('2  Annotation','1  Annotation'),
  links.split('\n').slice(0,2).join('\n'),links+'\n'+link(1,id)])assert.throws(()=>weekly(xml,bad,at))
})

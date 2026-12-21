import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyCode,countyFeeds,jurisdictionReport} from '../src/jurisdictions.js'
import {inspectNotices} from '../scripts/ocean-notices.mjs'
import {register} from '../src/register.js'
const b=slots.find(x=>x.key==='county34029')
const at='2026-12-21T01:47:00.000Z'
const id='AAABBBBB-1111-4000-8888-111111111111'
const title='NOTICE TO BIDDERS - OPENING JANUARY 5, 2027'
const entry=(key,text)=>"<span class='glyphicon glyphicon-file'></span>&nbsp;<a target=_blank href=frmPubNoticeDetail.aspx?ID="+key+">"+text+"</a><br/>"
const listing=`<title>Public Notices | Ocean County Government</title><form action="./frmPublicNotices.aspx">
<input id="BodyPlaceHolder_radTypeActive" value="radTypeActive" checked="checked" />
<input id="BodyPlaceHolder_radTypeArchive" value="radTypeArchive" />
<div id='accordion1'><div class='panel panel-default'><div><a>Purchasing</a></div><div class='panel-collapse collapse' role='tabpanel'><div class='panel-body'>${entry(id,title)}${entry(id.replace('A','C'),'NOTICE OF INTENT TO AWARD CONTRACT')}</div></div></div></div>`
test('Ocean NJ active notice directory excludes awards and never infers due dates or packet access',async()=>{
 assert.deepEqual(countyFeeds.get('34029'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,4)
 for(const change of [{state:'NY'},{url:b.url+'?archive'},{limited:false},{fips:'34025'}])
  assert.equal(countyCode({...b,...change}),undefined)
 let dir
 const read=(s,prev)=>refresh(b,prev,at,async(url,options)=>{
  assert.ok(url===b.url||url.endsWith('?ID='+id))
  assert.equal(options.redirect,'manual')
  return new Response(s)
 },rows=>{dir=register(rows,null,at)})
 const good=await read(listing)
 assert.equal(good.read,1)
 assert.deepEqual(good.items,[])
 assert.equal(dir.rows[0][3],'')
 assert.match(dir.rows[0][1],/Opening 2027-01-05/)
 assert.ok(dir.rows[0][4].endsWith(id))
 const report=x=>jurisdictionReport(combine([x],Date.parse(at)),'NJ').totals.currentDirect
 assert.equal(report(b),0)
 assert.equal(report({...b,...good}),1)
 for(const bad of [listing.replace('checked','off'),listing.replace('Archive','Active'),listing.replace('Purchasing','County Library'),
  listing.replace('JANUARY 5','FEBRUARY 29'),listing.replace('href=frm','href=https://example.org/frm'),
  listing.replace(title,'CANCELLED'),listing.replace(entry(id,title),''),listing.replace(entry(id,title),entry(id,title).repeat(2))]){
  const fail=await read(bad,good)
  assert.equal(fail.failure,'layout')
  assert.equal(fail.checked,good.checked)
  assert.equal(report({...b,...fail}),0)
 }
})
const detail=`<title>Public Notice | Ocean County Government</title>
<form method="post" action="./frmPubNoticeDetail.aspx?ID=${id}" id="form2">
<h3 class='notice-detail-title'>${title}</h3><b>End Date :</b> 1/6/2027
<td>NOTICE IS HEREBY GIVEN that sealed bids for the furnishing and delivery of:<br/><br/>1. Paper towels<br/>2. Paint<br/><br/>for the County of Ocean, will be received by the Purchasing Agent of the County of Ocean on Tuesday, January 5, 2027 at 11:00 a.m., prevailing time.<br/>PRIVATE</td>`
test('offline review binds notice to the active link, preserves line boundaries and skips contacts',()=>{
 const inspect=(...pages)=>inspectNotices(Buffer.from(listing),pages.map(s=>Buffer.from(s)))
 assert.equal(inspect().missing.length,1)
 const r=inspect(detail)
 assert.equal(r.missing.length,0)
 assert.equal(r.reviewRequired,true)
 assert.equal(r.reviewed[0].due,null)
 assert.equal(r.reviewed[0].lines.length,2)
 assert.ok(r.reviewed[0].lines[0].groups.length)
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE|2027-01-06/)
 const single=detail.replace(/:<br.*?for the County/,' Trash bags for the County')
 assert.equal(inspect(single).reviewed[0].lines[0].title,'Trash bags')
 assert.throws(()=>inspect(detail,detail))
 for(const token of [id,'JANUARY','January','Tuesday','2. Paint','1. Paper','11:00','Ocean County Government'])
  assert.throws(()=>inspect(detail.replace(token,'modified')))
})

import {verifyRotation} from '../scripts/rotation.mjs'
const other=id.replace('A','F')
const two=listing.replace(entry(id,title),entry(other,title)+entry(id,title))
async function cycle(index,page,prev,when=at){
 const seen=[]
 let dir
 const state=await refresh(b,prev,when,async (url,opts)=>{
  seen.push(url)
  assert.equal(opts.redirect,'manual')
  assert.ok(!opts.headers?.['If-None-Match'])
  if(seen.length===1)return new Response(index,{headers:{etag:'"index"'}})
  return typeof page==='string'?new Response(page):page
 },rows=>{dir=register(rows,null,when)})
 return {state,dir,seen}
}
const hour=n=>new Date(Date.parse(at)+n*3600000).toISOString()
test('one rotating subject sample, dated previews only, no queue entries or deadline credit',async()=>{
 const config=verifyRotation(slots),before=verifyRotation(slots.filter(x=>x!==b))
 assert.equal(config.daily-before.daily,6)
 const first=await cycle(two,detail,{...b,etag:'"old"',downloaded:at})
 const url=b.url.replace('frmPublicNotices.aspx','frmPubNoticeDetail.aspx?ID=')
 assert.deepEqual(first.seen,[b.url,url+id])
 assert.deepEqual(first.state.items,[])
 assert.equal(first.state.read,2)
 assert.equal(first.dir.rows.length,2)
 const r=first.dir.rows.find(row=>row[4]===url+id)
 assert.match(r[1],/Sample 2026-12-21 UTC · Paper towels \(1 of 2\)/)
 assert.equal(r[3],'')
 assert.equal(r[5],1)
 assert.doesNotMatch(JSON.stringify(first),/PRIVATE|prevailing|End Date|11:00/)
 const second=await cycle(two,detail.replace(id,other).replace('Paper towels','Desks').replace('Paint','Trash bags'),first.state,hour(8))
 assert.deepEqual(second.seen,[b.url,url+other])
 assert.match(second.dir.rows[0][1],/Trash bags/)
 assert.equal(second.state.subjectReview.fit,2)
 const publicRow=combine([{...b,...second.state}],Date.parse(hour(8)))[0]
 assert.equal(publicRow.subjectReview.displayed,2)
 assert.doesNotMatch(JSON.stringify(publicRow),/Paper towels|Trash bags|PRIVATE/)
 const third=await cycle(two,detail.replace('Paper towels','Chairs'),second.state,hour(16))
 assert.equal(third.state.subjectReview.fit,1)
 assert.doesNotMatch(JSON.stringify(third),/Paper towels/)
 const expired=await cycle(two,detail.replace(id,other),third.state,hour(64))
 assert.equal(expired.state.subjectReview.displayed,1)
 assert.doesNotMatch(JSON.stringify(expired),/Chairs/)
 const old=await cycle(two,null,third.state,'2027-01-06T06:00:00.000Z')
 assert.deepEqual(old.seen,[b.url])
 assert.equal(old.state.subjectReview.displayed,0)
})
test('changed identity, malformed details, removals and host limits never refresh old subject evidence',async()=>{
 const first=await cycle(two,detail)
 for(const bad of [detail.replace(id,other),detail+'CANCELLED',detail.replace('Paint','contact 1234567890'),
  detail.replace('Paint','<script>'),detail.replace('Tuesday','Friday'),detail.replace('Paint','x&commat;y')]){
  const x=await cycle(listing,bad,first.state,hour(8))
  assert.equal(x.state.subjectReview.status,'verify detail')
  assert.equal(x.dir.rows[0][5],0)
  assert.doesNotMatch(JSON.stringify(x),/Paper towels/)
 }
 const change=await cycle(two.replace('JANUARY 5','JANUARY 6').replaceAll('JANUARY 5','JANUARY 7'),detail,first.state,hour(8))
 assert.equal(change.state.subjectReview.displayed,0)
 const fail=await cycle(two,new Response('',{status:429,headers:{'Retry-After':'86400'}}),first.state,hour(8))
 assert.equal(fail.state.failure,'HTTP 429')
 assert.equal(fail.state.retryAt,hour(32))
 assert.equal(fail.state.checked,at)
 assert.equal(fail.state.diagnostic.page,2)
 assert.equal(fail.dir,undefined)
 assert.doesNotMatch(JSON.stringify(fail),/Paper towels/)
 const recover=await cycle(two,detail,fail.state,hour(32))
 assert.ok(recover.seen[1].endsWith(id))
 assert.equal(recover.state.subjectReview.displayed,1)
 const challenge=await cycle(two,'<title>Just a moment</title>')
 assert.equal(challenge.state.failure,'challenge')
 assert.equal(challenge.dir,undefined)
})

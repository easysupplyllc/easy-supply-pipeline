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
  assert.equal(url,b.url)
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

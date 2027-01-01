// The county's linked Solicitations RSS includes the full notice. Read
// that public feed only. The synopsis is truncated and the linked packet
// is not a second observation or a verified document.
import {easternCutoff} from '../public/cutoff.js'
const origin='https://franklincounty.ky.gov'
const feed=origin+'/category/solicitations/feed/'
const issuer='Franklin County, KY'
const detail=/^https:\/\/franklincounty\.ky\.gov\/invitation-to-bid-[a-z0-9-]{3,160}\/$/
const months='January February March April May June July August September October November December'.split(' ')
const check=ok=>{if(!ok)throw Error('layout')}
function one(text,re){
 const matches=[...text.matchAll(re)]
 check(matches.length===1)
 return matches[0]
}
export function franklinCode(b){
 if(b.key==='county21073'&&b.name===issuer&&b.state==='KY'&&b.fips==='21073'&&
    b.format==='franklinKy'&&b.url===feed&&b.limited===true)return b.fips
}
export function franklinClock({id,buyer,href,due,close}){
 if(!/^KY21073-[1-9]\d{0,8}$/.test(id)||buyer!==issuer||!detail.test(href)||!/^20\d\d-\d\d-\d\d$/.test(due))return
 const m=/^(1[0-2]|[1-9]):([0-5]\d) ([AP]M) (EST|EDT)$/.exec(close)
 if(!m)return
 const hour=String(+m[1]%12+(m[3]==='PM'?12:0)).padStart(2,'0')
 const end=easternCutoff(due+'T'+hour+':'+m[2]+':00'+(m[4]==='EDT'?'-04:00':'-05:00'))
 if(end!==null)return {local:due+' '+close,utc:new Date(end).toISOString(),verify:true}
}
export function franklinKy(b,xml,add,at,day,clean,publishable,summaries){
 const now=Date.parse(at)
 check(franklinCode(b)&&Number.isFinite(now)&&xml.length<=500000&&
  /^<\?xml [^>]+><rss version="2\.0"/.test(xml)&&/<\/channel>\s*<\/rss>\s*$/.test(xml)&&
  !/<!DOCTYPE|<!ENTITY|<!--|<script\b|<iframe\b|<style\b|<form\b|<template\b|\uFFFD/i.test(xml))
 const [head,...items]=xml.split('<item>')
 check(items.length&&items.length<=30&&items.length===(xml.match(/<\/?item\b/g)||[]).length/2&&
  (xml.match(/<\/?channel\b/g)||[]).length===2&&head.includes('<channel>')&&head.includes('<title>Solicitations | Franklin County</title>')&&
  head.includes('<description>KENTUCKY</description>')&&head.includes('<link>'+origin+'</link>')&&
  one(head,/<atom:link href="([^"]+)" rel="self" type="application\/rss\+xml" \/>/g)[1]===feed)
 const ids=new Set(),links=new Set(),active=[]
 for(const item of items){
  const parts=item.split('</item>')
  check(parts.length===2&&(!parts[1].trim()||/^\s*<\/channel>\s*<\/rss>\s*$/.test(parts[1])))
  const row=parts[0]
  for(const tag of ['title','link','guid','post-id','category','pubDate','content:encoded']){
   check(row.split('<'+tag).length===2&&row.split('</'+tag+'>').length===2)
  }
  const title=clean(one(row,/<title>([^<>]+)<\/title>/g)[1])
  const href=one(row,/<link>([^<>]+)<\/link>/g)[1]
  const guid=one(row,/<guid isPermaLink="false">([^<>]+)<\/guid>/g)[1]
  const post=one(row,/<post-id xmlns="com-wordpress:feed-additions:1">([1-9]\d{0,8})<\/post-id>/g)[1]
  const id='KY21073-'+post
  check(publishable(href.slice(origin.length))&&guid===origin+'/?p='+post&&detail.test(href)&&!links.has(href)&&!ids.has(id)&&
   one(row,/<category><!\[CDATA\[([^\]]+)\]\]><\/category>/g)[1]==='Solicitations')
  links.add(href)
  ids.add(id)
  const published=one(row,/<pubDate>([^<>]+)<\/pubDate>/g)[1]
  const start=Date.parse(published)
  check(start<=now&&new Date(start).toUTCString().replace('GMT','+0000')===published)
  const posted=new Date(start).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
  const body=one(row,/<content:encoded><!\[CDATA\[([\s\S]*?)\]\]><\/content:encoded>/g)[1]
  check(!body.includes(']]>')&&!/\b(?:hidden|aria-hidden|display\s*:|visibility\s*:)/i.test(body)&&/^INVITATION TO BID [–-] .{3,120}$/i.test(title)&&publishable(title)&&
   clean(one(body,/<h2\b[^>]*>([^<>]+)<\/h2>/g)[1])===title&&
   body.includes('Bids shall be delivered to:<br>Franklin County Fiscal Court<br>')&&
   !/\b(?:cancel\w*|withdraw\w*|postpon\w*|awarded|closed|rescind\w*|extended|revised deadline|amended deadline)\b/i.test(clean(body)))
  const files=[...body.matchAll(/<a\b[^>]* href="([^"]+)">Click to Download Bid Packet<\/a>/g)]
  check(files.length===1&&(body.match(/<a\b(?! href="mailto:)/gi)||[]).length===1&&
   /^https:\/\/franklincounty\.ky\.gov\/wp-content\/uploads\/20\d\d\/(?:0[1-9]|1[012])\/[A-Za-z0-9_-]{2,160}\.pdf$/.test(files[0][1]))
  const [,month,d,y,hour,minute,period,zone]=one(body,/<strong>Bids must be physically received at the address above no later than:<\/strong><br>([A-Za-z]+) (\d{1,2}), (20\d\d), AT (1[0-2]|[1-9]):([0-5]\d) ([AP])\.M\. EASTERN (STANDARD|DAYLIGHT) TIME<\/p>/g)
  check((clean(body).match(/no later than/gi)||[]).length===1&&
   (clean(body).match(/EASTERN (?:STANDARD|DAYLIGHT) TIME/gi)||[]).length===1)
  const due=day((months.indexOf(month)+1)+'/'+d+'/'+y)
  const close=hour+':'+minute+' '+period+'M '+(zone==='STANDARD'?'EST':'EDT')
  const clock=franklinClock({id,buyer:issuer,href,due,close})
  check(clock&&Date.parse(clock.utc)>start&&Date.parse(clock.utc)-start<=366*86400000)
  if(Date.parse(clock.utc)<=now)continue
  // Only a digest of the notice enters a fit revision. No addresses,
  // contact fields, file contents or arbitrary links leave this parser.
  summaries?.set(id,body)
  active.push([id,title,due,href,issuer,posted,close,close])
 }
 check(active.length)
 for(const fields of active)add(...fields)
}

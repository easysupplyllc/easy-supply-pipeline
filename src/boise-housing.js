// Authority news is a limited sample. Only its own dated purchasing
// paragraphs are eligible. Do not follow embedded documents or contacts.
const root='https://bcacha.org'
const feed=root+'/feed/'
const agency='Boise City Housing Authority'
const months='January February March April May June July August September October November December'.split(' ')
const check=ok=>{if(!ok)throw Error('layout')}
function date(value,day){
 const m=/^([A-Z][a-z]+) ([1-9]|[12]\d|3[01]), (20\d\d)$/.exec(value)
 const result=m&&day((months.indexOf(m[1])+1)+'/'+m[2]+'/'+m[3])
 check(result)
 return result
}
function local(time){
 return new Date(time).toLocaleDateString('sv-SE',{timeZone:'America/Boise'})
}
function field(body,name){
 const parts=body.split('<strong>'+name+':</strong>')
 check(parts.length===2)
 const v=/^ ([^<>]+)(?:<br>|<\/p>)/.exec(parts[1])
 check(v)
 return v[1].trim()
}
export function boiseHousing(b,xml,add,at,day,clean,publishable,summaries){
 check(b.key==='bcha'&&b.state==='ID'&&b.name===agency&&b.url===feed&&b.limited===true&&!b.fips)
 const page=xml.replace(/\s+/g,' ').trim()
 check(!page.includes('�')&&page.startsWith('<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" ')&&
  !/<!DOCTYPE|<!ENTITY|<base\b|<script\b|<template\b/i.test(page)&&
  page.split('<channel>').length===2&&page.endsWith('</item> </channel> </rss>'))
 const [header,...items]=page.slice(0,-' </channel> </rss>'.length).split('<item>')
 check(header.includes('<channel> <title>Boise City/Ada County Housing Authorities</title> '+
  '<atom:link href="'+feed+'" rel="self" type="application/rss+xml" /> <link>'+root+'</link>')&&
  items.length>0&&items.length<=10&&items.length===(page.match(/<item\b/gi)||[]).length)
 const now=Date.parse(at),today=local(now),ids=new Set(),links=new Set(),active=[]
 let previous=now
 for(const part of items){
  const row=part.trim()
  check(row.split('</item>').length===2&&row.endsWith('</item>'))
  const start=/^<title>([^<>]+)<\/title> <link>(https:\/\/bcacha\.org\/news\/[a-z0-9-]{4,150}\/)<\/link> /.exec(row)
  const when=/<pubDate>([^<>]+)<\/pubDate>/.exec(row)
  const guid=/<guid isPermaLink="false">https:\/\/bcacha\.org\/\?p=([1-9]\d{2,9})<\/guid>/.exec(row)
  check(start&&when&&guid&&['title','link','guid','pubDate','content:encoded'].every(tag=>
   row.split('<'+tag+'>').length+row.split('<'+tag+' ').length===3&&row.split('</'+tag+'>').length===2))
  const published=Date.parse(when[1])
  check(published<=previous&&new Date(published).toUTCString().replace('GMT','+0000')===when[1])
  previous=published
  const id='BCHA-post-'+guid[1],href=start[2],title=clean(start[1])
  check(!ids.has(id)&&!links.has(href))
  ids.add(id);links.add(href)
  if(now-published>120*86400000)continue
  const content=/<content:encoded><!\[CDATA\[(.*?)\]\]><\/content:encoded>/.exec(row)
  check(content&&!content[1].includes(']]>')&&content.index>guid.index&&guid.index>when.index)
  const body=content[1]
  if(!/\b(?:bids?|rf[qpbi]|proposals?|solicitations?|itb|addend\w*)\b/i.test(title)&&!body.includes('Bid Submission Deadline:'))continue
  const label=/^Requests? for Bids: (.{3,125})$/.exec(title)?.[1]
  check(publishable(label)&&!/[�&]|\b(?:withdraw\w*|cancel\w*|postpon\w*|retract\w*|closed|awarded|rescinded|extended|superseded)\b/i.test(label)&&
   !/\b(?:cancel(?:led|ed|lation)|withdrawn|postponed|rescinded|retracted|closed|awarded|extended|superseded|no longer accepting)\b/i.test(clean(body))&&
   field(body,'Issuing Agency')===agency+' (BCHA)')
  const plain=clean(body)
  for(const marker of ['Issuing Agency','Bid Issuing Date','Bid Submission Deadline'])
   check(plain.split(marker+':').length===2)
  const posted=date(field(body,'Bid Issuing Date'),day)
  const stamp=/^((?:1[012]|[1-9])(?::[0-5]\d)?) ([ap])\.m\. on (.+)$/.exec(field(body,'Bid Submission Deadline'))
  check(stamp&&posted===local(published)&&posted<=today)
  const due=date(stamp[3],day)
  check(due>=posted&&Date.parse(due)-Date.parse(posted)<=120*86400000)
  if(due<today)continue
  const visit=/\bmandatory\b/i.test(body)
  const clock=stamp[1]+(stamp[1].includes(':')?'':':00')+' '+stamp[2].toUpperCase()+'M'
  summaries?.set(id,body)
  active.push([id,label,due,href,agency,posted,clock+(visit?' mandatory':''),null,null,{visit}])
 }
 check(active.length)
 for(const args of active)add(...args)
}

// Board activity is an early warning, not an open solicitation. Never emit
// meeting dates as deadlines or publish the board's raw agendas or contacts.
import {createHash} from 'node:crypto'
import {checkListing} from '../src/feed-health.js'
const check=ok=>{if(!ok)throw Error('layout')}
const plain=s=>s.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
const normalized=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
const signal=/\b(?:bids?|bidding|procurement|solicitations?|rf[qpbi]s?|ifbs?|itbs?|request for (?:proposals?|quotes?)|purchasing (?:items?|contracts?))\b/i
function meetingIndex(b,body){
 const slug=b.county.toLowerCase().replace(/ county$/,'').replaceAll(' ','-')
 check(b.url==='https://www.faircounty.com/counties/'+b.state.toLowerCase()+'/'+slug&&
  body.includes('<link rel="canonical" href="'+b.url+'"')&&
  ['',' (Free)'].some(tag=>body.includes('<title>'+b.county+', '+b.state+' Bids and Procurement'+tag+' | FairCounty</title>')))
 const section=body.split('id="meetings-title"')[1]?.split('</section>')[0]||''
 const summary=plain(section)
 const m=summary.match(/Collecting automatically .{0,80}Newest item ([A-Z][a-z]{2} \d{1,2}, 20\d\d) Upcoming \((\d+)\) Past \((\d+)\)/)
 check(m&&section.includes('Purchasing items')&&Number(m[2])+Number(m[3])>0)
 const date=new Date(m[1]+' UTC')
 check(!isNaN(date)&&date.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})===m[1])
 const rows=[...section.matchAll(/<tr id="meeting-\d+">([\s\S]*?)<\/tr>/g)].map(x=>plain(x[1]))
 check(rows.length===Number(m[2])&&rows.every(x=>x.length>10))
 // Also flag newly available bid routes and current bid cards, without
 // treating directory text or an empty provider tab as issuer evidence.
 const open=body.split('id="open-title"')[1]?.split(/id="past-title"|<\/section>/)[0]||''
 const cards=[...open.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(x=>plain(x[1]))
 const status=plain(open).match(/Current \((\d+)\)/)?.[1]??'untracked'
 const routes=[...body.matchAll(/href="(https:\/\/[^"?#]+)[^"]*"[^>]*>(?:(?:Bids|Agendas|Minutes|Meetings) page<\/a>|Bids on the county)/g)].map(x=>x[1])
 return {keys:[...m.slice(1),...rows,status,...cards.sort(),...routes.sort()],signals:rows.filter(x=>signal.test(x)).length,latest:date.toISOString().slice(0,10)}
}
function board(b,body){
 const text=plain(body)
 check(normalized(text).includes(normalized(b.county))&&/\b(?:agendas?|minutes|commissioners? court|board meetings?)\b/i.test(text))
 const entries=new Set(),hits=new Set()
 let records=0
 for(const [,href,label] of body.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  let u
  try{u=new URL(href.replace(/&amp;/g,'&'),b.url)}catch{continue}
  if(!/^https?:$/.test(u.protocol)||u.username||u.password)continue
  const line=plain(label)+' '+u.hostname+u.pathname
  if(line.length>620||!/(?:agenda|minute|meeting|packet|commission|\.pdf|viewfile|download|documentcenter|20\d\d)/i.test(line)&&!signal.test(line))continue
  const key=line+' '+[...u.searchParams].filter(([k,v])=>/^(?:id|fileid|aid|meetingid|itemid)$/i.test(k)&&/^\d+$/.test(v)).sort().join()
  if(/(?:agenda|minute|meeting|packet|viewfile|\.pdf|documentcenter)/i.test(line)&&/\d{2}/.test(line))records++
  entries.add(key)
  if(signal.test(plain(label))&&/\d{2}/.test(line))hits.add(key)
 }
 for(const row of body.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi,' ').split(/<\/(?:tr|li|p|article|h[1-6]|div)>/i)){
  const t=plain(row)
  if(t.length<9||t.length>600||!/(?:agenda|minutes|board meeting)/i.test(t)&&!signal.test(t))continue
  if(!/\d{2}/.test(t))continue
  entries.add(t)
  if(signal.test(t))hits.add(t)
 }
 check(records>0&&entries.size>=2&&entries.size<=5000)
 return {keys:[...entries].sort(),signals:hits.size}
}
export function agenda(b,html,prior){
 checkListing(html)
 const body=html.replace(/<!--[\s\S]*?-->|<(script|style|template|nav|footer|svg|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 check(/<\/html>/i.test(body)&&/<title[^>]*>[^<]+<\/title>/i.test(body)&&!/<title[^>]*>[^<]*(?:404|not found|error|denied|forbidden|redirect|unavailable)/i.test(body))
 const secondary=b.source.format==='meetingIndex'
 const {keys,signals,latest}=secondary?meetingIndex(b,body):board(b,body)
 const hash=createHash('sha256').update(JSON.stringify([b.url,keys])).digest('hex')
 return {hash,changed:hash!==(prior?.hash||b.source.hash),agendaOnly:true,indexOnly:secondary,signals,latest,rows:[]}
}

// Only fingerprint public record headings, never hidden agenda contents.
export function minutes(b,html,prior){
 checkListing(html)
 const body=html.split('</main>')[0].replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 const slug=b.county.toLowerCase().replace(/ county$/,'').replaceAll(' ','-')
 check(html.includes('</main>')&&b.url==='https://www.faircounty.com/counties/'+b.state.toLowerCase()+'/'+slug+'/minutes'&&
  body.includes('<link rel="canonical" href="'+b.url+'"')&&
  ['','Meeting '].some(prefix=>body.includes('<title>'+b.county+', '+b.state+' '+prefix+'Agendas &amp; Minutes | FairCounty</title>')))
 const headings=[...body.matchAll(/<h3 class="usa-collection__heading">([\s\S]*?)<\/h3>/g)]
 check(headings.length>0&&headings.length===(body.match(/class="usa-collection__item"/g)||[]).length)
 const dates=[],keys=[]
 for(const [,h] of headings){
  const date=h.match(/<time dateTime="(20\d\d-\d\d-\d\d)T/)?.[1]
  if(date){
   check(Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date))
   dates.push(date)
  }else check(h.includes('Date not stated'))
  keys.push(plain(h))
 }
 check(dates.length)
 const hash=createHash('sha256').update(JSON.stringify([b.url,keys.sort()])).digest('hex')
 return {hash,changed:hash!==(prior?.hash||b.source.hash),indexOnly:true,agendaOnly:true,latest:dates.sort().at(-1),signals:keys.filter(x=>signal.test(x)).length,rows:[]}
}

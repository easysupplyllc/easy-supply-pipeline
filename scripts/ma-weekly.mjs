// Offline preflight only. node scripts/ma-weekly.mjs SAVED_PDF UTC_CAPTURE
// Source: https://www.mass.gov/doc/commbuys-home-page-bid-count/download
// Compare Poppler's printed rows and link annotations from the same bytes.
// Never visit COMMBUYS, assert open status or grant state coverage here.
import {spawnSync} from 'node:child_process'
import {readFileSync,statSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {readExport} from './statewide.mjs'

const check=ok=>{if(!ok)throw Error('Check weekly bulletin layout, date and annotations')}
const region='America/New_York'
const months='January February March April May June July August September October November December'.split(' ')
const header=['Org ID','Organization','Bid Date','Bid Time','Description','Bid Number']
const edge=[80,115,224,291,341,584]
const text=words=>words.join(' ').replaceAll('&amp;','&').replaceAll('&#39;',"'").replaceAll('&apos;',"'").replaceAll('&quot;','"')
function date(s){
 const m=/^([A-Z][a-z]+) (\d\d?), (20\d\d)$/.exec(s)
 check(m)
 const iso=m[3]+'-'+String(1+months.indexOf(m[1])).padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
 return iso
}
function lines(page){
 const result=new Map()
 // Parse only the fixed word elements emitted by pdftotext. The PDF
 // cannot provide markup or substitute a link for a printed number.
 const words=page.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="[\d.]+" yMax="[\d.]+">([^<>]+)<\/word>/g)
 let n=0
 for(const [,left,top,value] of words){
  const y=Math.round(+top*10),x=+left
  check(x>=80&&x<792&&y>0&&y<6120&&++n<=2000)
  if(!result.has(y))result.set(y,[])
  result.get(y).push({x,value})
 }
 check(n===page.split('<word ').length-1&&n>0)
 return [...result].sort(([a],[b])=>a-b).map(([,line])=>{
  const columns=header.map(()=>[])
  for(const {x,value} of line.sort((a,b)=>a.x-b.x))columns[edge.findLastIndex(e=>x>=e)].push(value)
  return columns.map(text)
 })
}
export function weekly(xml,annotations,at){
 check(new Date(at).toISOString()===at&&xml.includes('<title>Weekly Bids</title>')&&
  xml.includes('<meta name="Author" content="Massachusetts Operational Services Division"/>')&&
  xml.includes('<meta name="Subject" content="Massachusetts Government Bid Opportunities from COMMBUYS"/>'))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:region})
 const links=annotations.trim().split(/\r?\n/)
 check(/^Page\s+Type\s+URL$/.test(links.shift()))
 const pages=xml.split('<page width="792.000000" height="612.000000">').slice(1)
 check(pages.length&&pages.length<=40&&pages.length===xml.split('<page ').length-1)
 const records=[],seen=new Set()
 let issue
 for(const [i,page] of pages.entries()){
  const pair=page.split('</page>')
  check(pair.length===2)
  const table=lines(pair[0])
  if(!i){
   const headline=()=>table.shift().filter(Boolean).join(' ')
   check(headline()==='New Bids Available')
   const published=headline()
   issue=date(published.replace(/^Monday, /,''))
   check(published.startsWith('Monday, ')&&new Date(issue).getUTCDay()===1&&issue<=today&&Date.parse(today)-Date.parse(issue)<7*86400000)
  }
  check(table.shift()?.join('|')===header.join('|'))
  const rows=[]
  for(const line of table){
   if(line[0]){
    check(/^\d{4}$/.test(line[0])&&line.every(Boolean))
    rows.push(line)
   }else{
    // Wrapped agency, date and description lines cannot cross pages.
    check(rows.length&&!line[3]&&!line[5])
    for(const c of [1,2,4])if(line[c])rows.at(-1)[c]+=' '+line[c]
   }
  }
  check(rows.length>0)
  for(const [org,agency,day,clock,title,id] of rows){
   check(/^BD-\d\d-\d{4}-[A-Z0-9]+-[A-Z0-9]+-\d{6}$/.test(id)&&id.split('-')[2]===org&&!seen.has(id))
   seen.add(id)
   const href='https://www.commbuys.com/bso/external/bidDetail.sdo?docId='+id+'&external=true&parentUrl=bid'
   check(links.shift()?.trim().replace(/\s+/g,' ')===String(i+1)+' Annotation '+href)
   check(/^(?:1[012]|[1-9]):[0-5]\d [AP]M$/.test(clock)&&!/&(?:#|[a-z]+;)/i.test(title+agency))
   // Bid Date and unzoned Bid Time are hints only, even for future rows.
   records.push({agency,title,id,dueDate:date(day),clock})
  }
 }
 check(!links.length)
 // A validated numeric agency segment can resemble a phone number.
 // Keep raw identifiers out of the generic free-text importer.
 const rows=readExport('MA',JSON.stringify(records.map(r=>({...r,id:r.id.replaceAll('-','_')}))),at)
 check(rows.length===records.length&&rows.every(r=>r.disposition==='verify'&&r.dateHint))
 const future=rows.filter(r=>r.dateHint>today)
 return {issue,pages:pages.length,checked:rows.length,buyers:new Set(rows.map(r=>r.buyer)).size,
  future:future.length,titleMatches:future.filter(r=>r.groups.length).length,verifiedOpen:0,
  digest:createHash('sha256').update(JSON.stringify(records)).digest('hex')}
}
export function replayWeekly(file,at){
 const stat=statSync(file)
 check(stat.isFile()&&stat.size>0&&stat.size<=4000000)
 const input=readFileSync(file)
 check(input.length===stat.size&&input.subarray(0,5).toString()==='%PDF-')
 function run(bin,args){
  const result=spawnSync(bin,args,{input,encoding:'utf8',timeout:10000,maxBuffer:8*1024*1024})
  check(result.status===0&&!result.stderr)
  return result.stdout
 }
 return weekly(run('pdftotext',['-bbox-layout','-','-']),run('pdfinfo',['-url','-']),at)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(replayWeekly(...process.argv.slice(2))))}
 catch{console.error('Use the current Massachusetts weekly bulletin and a UTC capture time with Poppler installed.');process.exitCode=1}
}

// Offline only. Start from manually verified county government links. Never crawl
// candidate URLs. Inspect the official buyer scope and every result before adding.
import {readFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import counties from '../src/counties.json' with {type:'json'}
import {placeCounty,verifyRotation} from './rotation.mjs'
import {slots} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard,countyTitle,countedCivic} from '../src/boards.js'
import {checkListing} from '../src/feed-health.js'
import {register} from '../src/register.js'

// Official county domains outside .gov must be reviewed individually.
const countyHosts=new Map([
 ['www.barrowga.org','13013'],
 ['www.worthcountyboc.com','13321'],
 ['sc-orangeburgcounty.civicplus.com','45075'],
 ['www.yakimacounty.us','53077'],
 ['www.lowndescounty.com','13185'],
 ['www.scotlandcounty.org','37165'],
 ['www.waynegov.com','37191'],['www.wilkescounty.net','37193'],
 ['www.casscounty.com','29037'],
 ['www.ellisco.net','20051'],['www.sewardcountyks.org','20175'],
 ['www.co.sherburne.mn.us','27141'],
 ['www.co.cowlitz.wa.us','53015'],['www.co.jefferson.wa.us','53031'],
 ['www.laurenscoga.org','13175'],['www.sumtercountyga.us','13261'],
 ['www.coffeycountyks.org','20031'],
 ['www.co.ottawa.oh.us','39123'],['qac.org','24035'],['www.fordcounty.net','20057'],
 ['humboldtgov.org','06023'],['www.levycounty.org','12075'],
 ['www.alleganygov.org','24001'],['www.burkenc.org','37023'],
 ['www.hokecounty.net','37093'],['www.washingtongov.org','39167'],
 ['www.fultoncountyoh.com','39051'],['www.clearcreekcounty.us','08019'],
 ['www.co.calumet.wi.us','55015'],['www.hallcounty.org','13139']
])
function portal(url){
 const u=new URL(url)
 return u.hostname.replace(/^www\./,'')+u.pathname.toLowerCase().replace(/\/bids(?:\.aspx)?\/?$/,'/bids')
}
// Offline evidence only. Do not seed closed work or add archive requests to the rotation.
function recentActivity(b,archive){
 if(!Buffer.isBuffer(archive)||archive.length>2200000)throw Error('Review archive')
 const html=new TextDecoder('utf8',{fatal:true}).decode(archive)
 checkListing(html)
 if(!countyTitle(b,html)||!html.includes('<option value="All" selected>All Bids</option>')||
    !html.includes('name="showAllBids" checked'))throw Error('Check archive scope')
 const cards=html.split('class="bidTitle"').slice(1)
 if(b.countedGrid){
  const selectors=html.match(/<select\b[^>]*id="CatID"[^>]*>[^]*?<\/select>/gi)||[]
  const toggles=html.match(/<input\b[^>]*id="showAllBids"[^>]*>/gi)||[]
  if(selectors.length!==1||!selectors[0].includes('<option value="All" selected>All Bids</option>')||
     selectors[0].match(/<option\b[^>]*\bselected\b/gi)?.length!==1||toggles.length!==1||
     !toggles[0].includes('name="showAllBids" checked'))throw Error('Check archive controls')
  countedCivic(html,cards.length,selectors[0],null,true)
 }
 const rows=[]
 for(const x of cards){
  const id=x.match(/href="bids\.aspx\?bidID=([1-9]\d*)"/i)?.[1]
  const status=x.split('class="bidStatus"')[1]
  if(!id||!status||/<span>Open<\/span>/i.test(status))throw Error('Reconcile archive')
  // Never borrow a date from a footer or second status block.
  const field=status.split('</div>').slice(0,b.countedGrid?2:1).join('</div>')
  if(b.countedGrid&&(field.match(/<span>(?:Closed|Awarded|Cancelled)<\/span>/g)||[]).length!==1)throw Error('Check archive status')
  const m=field.match(/<span>(?:Closed|Awarded)<\/span><br>\s*<span>(\d{1,2})\/(\d{1,2})\/(20\d\d) /)
  if(!m)continue
  const date=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
  const age=Date.parse(b.checked)-Date.parse(date)
  if(age>=86400000&&age<=180*86400000&&new Date(date).toISOString().startsWith(date))rows.push({id,date})
 }
 if(!rows.length)throw Error('No recent county posting')
 return {...rows.sort((a,b)=>b.date.localeCompare(a.date))[0],sha256:createHash('sha256').update(archive).digest('hex')}
}
export function onboard(inputs,existing=slots,known=countyFeeds){
 const boards=[],seed={}
 const used=new Set(existing.map(b=>portal(b.url)))
 const areas=new Set(known.keys())
 for(const {state,fips,url,verifiedCounty,bytes,checked,archive,countedGrid} of inputs){
  const county=Object.hasOwn(counties,state)&&counties[state].find(([id])=>id===fips)?.[1]
  const city=state==='VA'&&county?.endsWith(' city')
  if(!county||!(county.endsWith(' County')||city&&countedGrid===true)||verifiedCounty!==true)throw Error('Verify direct county scope')
  const name=(city?'City of '+county.slice(0,-5):county)+', '+state
  if(!/^https:\/\/[a-z0-9.-]+\/bids(?:\.aspx)?\/?$/i.test(url))throw Error('Unsupported portal')
  const host=new URL(url).hostname
  if((!host.endsWith('.gov')&&countyHosts.get(host)!==fips)||used.has(portal(url))||areas.has(fips))throw Error('Duplicate or unsupported portal')
  if(!Buffer.isBuffer(bytes)||bytes.length>2200000||new Date(checked).toISOString()!==checked)throw Error('Invalid snapshot')
  const html=new TextDecoder('utf8',{fatal:true}).decode(bytes)
  checkListing(html)
  const key='county'+fips
  if(existing.some(b=>b.key===key))throw Error('Reserved key')
  const b={key,name,state,url,format:'civic',limited:true,checked,fips,sourceHash:createHash('sha256').update(bytes).digest('hex')}
  if(countedGrid===true)b.countedGrid=true
  if(!countyTitle(b,html))throw Error('County title mismatch')
  if(countyCode(b)!==fips)throw Error('FIPS mismatch')
  const pool=existing.concat(boards)
  Object.assign(b,placeCounty(pool))
  verifyRotation([...pool,b])
  const parsed=parseBoard(b,html,false,rows=>{seed[key]=register(rows,null,checked)})
  if(!parsed.read){
   b.archiveProof=recentActivity(b,archive)
   parseBoard(b,html)
  }
  Object.assign(b,parsed)
  if(seed[key].omitted||Buffer.byteLength(JSON.stringify(b))>110000)throw Error('Review page size')
  boards.push(b)
  used.add(portal(url))
  areas.add(fips)
 }
 return {boards,seed}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const rows=JSON.parse(readFileSync(0,'utf8'))
 const inputs=rows.map(r=>({...r,bytes:readFileSync(r.path),archive:r.archivePath&&readFileSync(r.archivePath),checked:statSync(r.path).mtime.toISOString()}))
 console.log(JSON.stringify(onboard(inputs),null,1))
}

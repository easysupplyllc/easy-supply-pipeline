// Offline only. Start from manually verified county government links. Never crawl
// candidate URLs. Inspect the official buyer scope and every result before adding.
import {readFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import counties from '../src/counties.json' with {type:'json'}
import {placeCounty,verifyRotation} from './rotation.mjs'
import {slots} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard,countyTitle} from '../src/boards.js'
import {register} from '../src/register.js'

// Official county domains outside .gov must be reviewed individually.
const countyHosts=new Map([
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
export function onboard(inputs,existing=slots,known=countyFeeds){
 const boards=[],seed={}
 const used=new Set(existing.map(b=>portal(b.url)))
 const areas=new Set(known.keys())
 for(const {state,fips,url,verifiedCounty,bytes,checked} of inputs){
  const county=Object.hasOwn(counties,state)&&counties[state].find(([id])=>id===fips)?.[1]
  if(!county||!county.endsWith(' County')||verifiedCounty!==true)throw Error('Verify direct county scope')
  const name=county+', '+state
  if(!/^https:\/\/[a-z0-9.-]+\/bids(?:\.aspx)?\/?$/i.test(url))throw Error('Unsupported portal')
  const host=new URL(url).hostname
  if((!host.endsWith('.gov')&&countyHosts.get(host)!==fips)||used.has(portal(url))||areas.has(fips))throw Error('Duplicate or unsupported portal')
  if(!Buffer.isBuffer(bytes)||bytes.length>2200000||new Date(checked).toISOString()!==checked)throw Error('Invalid snapshot')
  const html=bytes.toString('utf8')
  const key='county'+fips
  if(existing.some(b=>b.key===key))throw Error('Reserved key')
  const b={key,name,state,url,format:'civic',limited:true,checked,fips,sourceHash:createHash('sha256').update(bytes).digest('hex')}
  if(!countyTitle(b,html))throw Error('County title mismatch')
  if(countyCode(b)!==fips)throw Error('FIPS mismatch')
  const pool=existing.concat(boards)
  Object.assign(b,placeCounty(pool))
  verifyRotation([...pool,b])
  const parsed=parseBoard(b,html,false,rows=>{seed[key]=register(rows,null,checked)})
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
 const inputs=rows.map(r=>({...r,bytes:readFileSync(r.path),checked:statSync(r.path).mtime.toISOString()}))
 console.log(JSON.stringify(onboard(inputs),null,1))
}

// Offline only. Review the official buyer's scope before allowlisting a tenant
// in county-ion.js. A shared portal does not attribute every ad to the county.
import {createHash} from 'node:crypto'
import {slots} from '../src/network.js'
import {directGrid} from '../src/county-ion.js'
import {countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {checkListing} from '../src/feed-health.js'
import {register} from '../src/register.js'
import {placeCounty,verifyRotation} from './rotation.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function decode(bytes){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>2200000)throw Error('Invalid capture')
 const html=new TextDecoder('utf8',{fatal:true}).decode(bytes)
 checkListing(html)
 return html
}
export function onboardGrid({key,name,state,fips,url,referral,checked,grid,authority,verifiedCounty},pool=slots,known=countyFeeds){
 const board={key,name,state,fips,url,referral,checked,limited:true,format:'ion'}
 if(!directGrid(board)||verifiedCounty!==true||new Date(checked).toISOString()!==checked)
  throw Error('Review direct county route')
 if(known.has(fips)||pool.some(b=>b.key===key||b.fips===fips||new URL(b.url).origin===new URL(url).origin))
  throw Error('Duplicate county or tenant')
 const source=decode(authority).replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
 const links=[...source.matchAll(/<a\b[^>]*?\shref="([^"]+)"[^>]*>\s*current bid opportunities\s*<\/a>/gi)]
 if(!links.length||links.some(m=>m[1]!==url))throw Error('Check current referral')
 const html=decode(grid)
 Object.assign(board,placeCounty(pool),{sourceHash:hash(grid),referralHash:hash(authority)})
 verifyRotation([...pool,board])
 let seed
 Object.assign(board,parseBoard(board,html,false,rows=>{seed=register(rows,null,checked)}))
 if(seed.omitted||seed.rows.length!==board.read||Buffer.byteLength(JSON.stringify(board))>110000)
  throw Error('Review grid size')
 return {board,seed}
}

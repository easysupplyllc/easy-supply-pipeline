// Offline only. Supply the active index followed by public notice captures.
// Never follow links, interpret a line as a distinct solicitation, or release work.
import {readFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {oceanNotices,noticeDetail} from '../src/ocean.js'
import {checkListing} from '../src/feed-health.js'

function check(ok){if(!ok)throw Error('Review county notice')}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
function page(bytes){
 check(Buffer.isBuffer(bytes)&&bytes.length<=2200000)
 const html=new TextDecoder('utf8',{fatal:true}).decode(bytes)
 checkListing(html)
 return html
}
export function inspectNotices(index,captures){
 const pending=new Map(oceanNotices(page(index)).map(r=>[r.id,r]))
 check(Array.isArray(captures)&&captures.length<=pending.size)
 const reviewed=[]
 for(const bytes of captures){
  const html=page(bytes)
  const {id,...notice}=noticeDetail(html,pending)
  reviewed.push({...notice,sourceHash:sha(bytes)})
  pending.delete(id)
 }
 return {reviewRequired:true,indexHash:sha(index),reviewed,missing:[...pending.values()].map(r=>r.href)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const paths=process.argv.slice(2)
 check(paths.length>0&&paths.length<=101)
 const [index,...captures]=paths.map(p=>{check(statSync(p).size<=2200000);return readFileSync(p)})
 console.log(JSON.stringify(inspectNotices(index,captures)))
}

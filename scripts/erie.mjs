// Parse a fresh local copy of the public board with the same row rules as the worker.
// Input and output are data only. Never execute markup or follow issuer links here.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {erieRows,erieUrl} from '../src/county-tables.js'
const digest=x=>createHash('sha256').update(x).digest('hex')
const {html,id,inventoryKey,opening}=JSON.parse(readFileSync(0,'utf8'))
const row=erieRows(html).find(r=>r.id===id)
if(!row?.verified||row.opening!==opening||digest(JSON.stringify(row.rev)).slice(0,24)!==inventoryKey)
 throw Error('Recheck issuer table')
const references=row.links.map((path,index)=>({
 id:'file-'+digest(path),locator:new URL(path,erieUrl).href,
 revised:index>0,kind:index?'amendment':'notice'
}))
console.log(JSON.stringify({listingHash:digest(row.rev),opening,references}))

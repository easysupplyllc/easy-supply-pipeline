// Secondary buyer index only. Never use award/result dates or treat an
// empty index as proof the issuer has no opportunities.
import {classify} from '../src/markets.js'
import {checkListing} from '../src/feed-health.js'
const check=ok=>{if(!ok)throw Error('layout')}
const norm=s=>s.toLowerCase().replace(/-/g,' ').replace(/[^a-z0-9 ]/g,'').trim().replace(/ +/g,'-')
const plain=s=>s.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#x27;|&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
export async function buyerIndex(b,html,prior){
 checkListing(html)
 const slug=norm(b.county)
 const match=b.url.match(/^https:\/\/bidauthor\.com\/agency\/([a-z0-9-]+)-([a-z]{2})-[a-f0-9]{12}$/)
 check(match&&match[2]===b.state.toLowerCase()&&
  (match[1]===slug||slug.endsWith('-county')&&match[1]==='county-of-'+slug.slice(0,-7)))
 const body=html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<!--[^]*?-->/g,'')
 check(body.includes('<link rel="canonical" href="'+b.url+'"'))
 const intro=plain(body).slice(0,1400)
 check(norm(intro).includes(slug)&&/County government\b/i.test(intro))
 const empty=/\bhas no bids open today\b/i.test(intro)
 const tables=[...body.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(m=>m[1]).filter(t=>/<caption[^>]*>Bids open now at /.test(t))
 check(tables.length===(empty?0:1)&&empty!==body.includes('Bids open now at '))
 const rows=[]
 if(!empty){
  const table=tables[0]
  const caption=table.match(/<caption[^>]*>Bids open now at ([^<]+?)\.\s*<time dateTime="(\d{4}-\d\d-\d\d)T/)
  check(caption&&norm(caption[1])===slug&&table.includes('>Closes</th>'))
  const block=table.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)?.[1]
  check(block)
  for(const [,row] of block.matchAll(/<tr class="kit-row">([\s\S]*?)<\/tr>/g)){
   const title=plain(row.match(/<span class="kit-row-title">([^<]+)<\/span>/)?.[1]||'')
   const ref=plain(row.match(/<span class="kit-row-note">([^<]+)<\/span>/)?.[1]||'')
   const value=row.match(/>Closes\s*<\/span><span class="kit-cell-text">([^<]+)<\/span>/)?.[1]
   check(title&&value&&title.length<=350&&ref.length<=150&&!/@|https?:|[\x00-\x1f]/i.test(title+ref))
   const hint=value.split(' · ')[0]
   let due=null
   if(hint!=='No date given'){
    const date=hint.match(/^([A-Z][a-z]{2}) (\d{1,2})(?:, (20\d\d))?$/)
    check(date)
    const iso=(date[3]||'2000')+'-'+String(months.indexOf(date[1])+1).padStart(2,'0')+'-'+date[2].padStart(2,'0')
    check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
    if(date[3])due=iso
   }
   rows.push({code:b.code,title,ref,href:b.url,due:null,indexDate:due,indexHint:hint,indexOnly:true,groups:classify(title)})
  }
  check(rows.length&&rows.length===(block.match(/<tr\b/g)||[]).length)
 }
 const keys=rows.map(r=>[r.title,r.ref,r.indexHint]).sort()
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([b.url,keys])))
 const hash=Buffer.from(digest).toString('hex')
 return {hash,changed:hash!==(prior?.hash||b.source.hash),rows,indexOnly:true}
}

// Upcoming RFB, competitive contracts and fair & open RFP only. No form submission or packet
// retrieval. Compare both rendered views before emitting a single row.
const routes=new Map([
 ['county34025',['RFB','Upcoming RFB&#39;s Search','F',0]],
 ['county34025cc',['CC','Upcoming RFP&#39;s Competitive Contracting Process','CC',5]],
 ['county34025rfp',['RFP','Upcoming RFP&#39;s Fair &amp; Open Process','P',3]]
])
export function monmouthCode(b){
 const route=routes.get(b.key)
 if(route&&b.format==='monmouth'&&b.fips==='34025'&&b.state==='NJ'&&b.limited===true&&
    b.url==='https://pol.co.monmouth.nj.us/Upcoming'+route[0]&&
    b.name==='Monmouth County, NJ · '+route[0])return b.fips
}
const check=ok=>{if(!ok)throw Error('layout')}
const clean=s=>s.replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
export function monmouth(b,html,add,day){
 check(monmouthCode(b))
 const [kind,title,prefix,type]=routes.get(b.key)
 const page=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 check(page.includes('<title>'+title+'</title>')&&(page.match(/<title\b/gi)||[]).length===1&&
  /<h4 id="purchasing-header"[^>]*>\s*Monmouth County Purchasing Division\s*<\/h4>/.test(page)&&
  page.includes('<form action="/Upcoming'+kind+'" method="post">')&&
  !/\bpagination\b|\brel\s*=\s*["']next["']|<base\b/i.test(page))
 if(kind==='RFB')for(const key of ['Keywords','RequestID'])
  check(page.includes('id="'+key+'" name="'+key+'" type="text" value=""'))
 const tables=page.match(/<table\b[^>]*>[\s\S]*?<\/table>/gi)||[]
 check(tables.length===1&&(page.match(/<table\b/gi)||[]).length===1&&
  tables[0].startsWith('<table id="bidTable" ')&&
  clean(tables[0].split('<tbody>')[0].replace(/<[^>]*>/g,' '))==='Due Date Request ID Title')
 const body=tables[0].match(/<tbody>([^]*?)<\/tbody>\s*<\/table>$/)?.[1]||''
 const tr=/<tr>([^]*?)<\/tr>/g,rows=[...body.matchAll(tr)]
 const cards=page.split('<div class="card bg-white">').slice(1)
 check(rows.length&&rows.length<=120&&!body.replace(tr,'').trim()&&cards.length===rows.length&&
  (page.match(/\/BidDetails\?/gi)||[]).length===2*rows.length)
 const seen=new Set(),verified=[]
 for(const [i,[,row]] of rows.entries()){
  const match=row.match(/^\s*<td>(\d{1,2}\/\d{1,2}\/20\d\d)<\/td>\s*<td>\s*<a href="([^"]+)">((?:CC|[FP])-\d{1,6}-20\d\d)<\/a>\s*<\/td>\s*<td>([^<>]+)<\/td>\s*$/)
  check(match)
  const [,when,href,id,raw]=match,due=day(when),label=clean(raw)
  check(due&&id.startsWith(prefix+'-')&&!seen.has(id)&&href==='/BidDetails?ID='+id+'&amp;BidType='+type&&
   label&&label.length<=750&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|rescinded|postpone|closed\b|&(?:#\w+|\w+);/i.test(label))
  seen.add(id)
  const card=cards[i].split('</a>')[0]
  check((card.match(/\bhref\s*=/gi)||[]).length===1&&card.endsWith('href="'+href+'">View')&&
   clean(card.replace(/<[^>]*>/g,' '))==='Request ID: '+id+' Due Date: '+when+' '+label+' View')
  verified.push([id,label,due,clean(href)])
 }
 // Preserve tail revisions including addenda beyond the display limit.
 for(const [id,label,due,href] of verified)add(id,label,due,href,'Monmouth County, NJ',null,label)
}

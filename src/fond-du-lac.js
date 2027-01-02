// The city's Open Bids column also contains expired articles. Never
// infer availability from its category, a pre-bid date or a file name.
const check=ok=>{if(!ok)throw Error('layout')}
const column='Open Bids</span></h2></div><div class="fusion-blog-shortcode fusion-blog-shortcode-1 fusion-blog-archive fusion-blog-layout-large fusion-blog-pagination fusion-blog-no-images">'+
 '<div class="fusion-posts-container fusion-posts-container-pagination fusion-no-meta-info" data-pages="1">'
const footer='</div></div><div class="fusion-clearfix"></div></article>'
const article=/^([1-9]\d{0,8})" class="fusion-post-large post-\1 post type-post status-publish format-standard hentry category-open-bids"><div class="fusion-post-content post-content"><h2 class="blog-shortcode-post-title entry-title">([^<>]+)<\/h2><div class="fusion-post-content-container">/
const receipt=/Fond du Lac, Wisconsin, until ((?:1[012]|0?[1-9]):[0-5]\d) ([AP])(?:\.M\. local time, |M (C[SD]T), on )([A-Z][a-z]+), ([A-Z][a-z]+) (\d{1,2})(st|nd|rd|th)?, (20\d\d)(?: at which time bids will be publicly opened|[.]$)/
export function fondDuLac(page,day,clean,today,date,section){
 const grid=section(page,column,'</article></div></div><div class="fusion-clearfix"></div></div></div><div class="fusion-layout-column')
 const parts=(grid+'</article>').split('<article id="blog-1-post-')
 check(parts.shift()===''&&parts.length>0&&parts.length<=60&&
  page.split('category-open-bids').length===parts.length+1&&page.includes('View Closed Bids</span>'))
 const posts=new Map(),ids=new Set(),out=[]
 for(const raw of parts){
  const head=article.exec(raw)
  check(head&&raw.endsWith(footer)&&raw.split('</article>').length===2)
  if(posts.has(head[1])){check(posts.get(head[1])===raw);continue}
  posts.set(head[1],raw)
  const body=raw.slice(head[0].length,-footer.length),text=clean(body)
  check(body.startsWith('<p>')&&body.endsWith('</p>')&&
   !/<(?:article|iframe|form|object)\b|hidden\b|display:\s*none|<\/h2>|fusion-post-content-container/i.test(body)&&
   (text.match(/\buntil\b/gi)||[]).length===1&&
   /sealed (?:bids|proposals) will be received (?:in|at) the City Administrative Office/i.test(text)&&
   !/cancel|postpon|withdrawn by the city|rescind|retract|addend|amend|extension of time|extended|revised deadline|award notice|withdrawal notice|bid withdrawn|no longer accepting|closed to bids/i.test(text))
  const m=receipt.exec(text)
  check(m)
  const [,clock,ampm,zone,weekday,month,d,suffix,year]=m
  const due=date(month+' '+d+', '+year,day)
  const instant=new Date(due+'T18:00:00Z')
  check(weekday===instant.toLocaleDateString('en-US',{weekday:'long',timeZone:'America/Chicago'}))
  if(zone)check(instant.toLocaleTimeString('en-US',{timeZone:'America/Chicago',timeZoneName:'short'}).endsWith(' '+zone))
  if(suffix)check(suffix===({one:'st',two:'nd',few:'rd',other:'th'})[new Intl.PluralRules('en-US',{type:'ordinal'}).select(+d)])
  if(due<today)continue
  const heading=clean(head[2]),ref=/^Request for Bid: (20\d\d-\d{3}) (.+)$/.exec(heading)
  // A dated headline and the envelope instructions must independently
  // agree. Leave unnumbered or conflicting open articles for review.
  check(ref&&text.includes('NO.'+ref[1]+'”')&&!ids.has(ref[1])&&
   (text.match(/\b20\d\d-\d{3}\b/g)||[]).length===1)
  ids.add(ref[1])
  const close='Due '+clock+' '+ampm+'M '+(zone||'local')
  out.push({id:ref[1],label:ref[2],due,close,revision:close,summary:raw})
 }
 return out
}

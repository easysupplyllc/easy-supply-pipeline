// The district publishes bid announcements, plan holders and results on
// one page. Only the first section advertises work. It has posting dates,
// not deadlines. Never request news links or retain the teaser text.
const url='https://napervilleparks.org/bidrfpsplanholderlist'
const buyer='Naperville Park District'
const check=ok=>{if(!ok)throw Error('layout')}
export function parkBids(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='ilnpd'&&b.name===buyer&&b.url===url&&b.state==='IL'&&b.limited===true)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<title>Bids, Plan Holder Lists & Bid Results | Naperville Park District</title>')&&
  page.split('rel="canonical"').length===2&&page.includes('<link rel="canonical" href="'+url+'">'))
 const parts=page.split('<h1>Open Bids</h1><div class="news-short-list">')
 check(parts.length===2)
 const body=parts[1].split('</div></div><div class="row btn-row"><a class="btn btn-primary" href="/news">View All</a></div></div></div></p><h2><div class="home-content general-news"><div class="container"><div class="news-body"><h1>Plan Holder Lists</h1>')
 check(body.length===2&&body[1].includes('Closed Bids</h2>'))
 const cards=body[0].split('<div class="news-item">')
 check(cards.shift()===''&&cards.length>0&&cards.length<=50)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const paths=new Set()
 for(const card of cards){
  const m=/^<a class="news-item-holder" href="news\/([A-Za-z0-9_-]{3,75})"><div class="list-img"><img alt="" src="\/upload\/news-thumbs\/[A-Za-z0-9_. -]+" \/><\/div><div class="list-desc"><p class="list-date">([A-Z][a-z]+) (\d\d?), (20\d\d)<\/p><p class="title">([^<>]+)<\/p><p class="teaser">([^<>]*)<\/p><\/div><\/a><\/div>$/.exec(card)
  check(m&&!paths.has(m[1].toLowerCase()))
  paths.add(m[1].toLowerCase())
  const month='January February March April May June July August September October November December'.split(' ').indexOf(m[2])+1
  const posted=day(month+'/'+m[3]+'/'+m[4]),label=clean(m[5])
  check(posted&&posted<=today&&publishable(label)&&label.length<=140&&m[6].length<=1500&&
   !/cancel|withdraw|postpon|rescind|awarded|closed bids?|plan holder|bid results|intent to award|sole source|\bRFI\b|�/i.test(clean(m[5]+' '+m[6])))
  const id='NPD '+m[1]+' '+posted
  summaries?.set(id,m[6])
  add(id,label,null,'/news/'+m[1],buyer,posted,'')
 }
}

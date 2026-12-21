// Commissioners' Bid Openings only. Publication windows do not establish
// submission deadlines, packet access, or authority for other offices.
const origin='https://www.miamicountyohio.gov'
export function miamiCode(b){
 if(b.key==='county39109'&&b.format==='miami'&&b.fips==='39109'&&b.limited===true&&
    b.state==='OH'&&b.name==='Miami County, OH'&&b.url===origin+'/bid-openings/')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
function local(value){
 const m=value.match(/^(\d{1,2})\/(\d{1,2})\/(20\d\d) (1[012]|[1-9]):([0-5]\d) (am|pm)$/)
 check(m)
 const day=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day))
 return day+'T'+String(m[4]%12+(m[6]==='pm'?12:0)).padStart(2,'0')+':'+m[5]
}
export function miami(b,html,add,now){
 check(miamiCode(b))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</html>')&&page.includes('<title>Bid Openings | Miami County Ohio</title>')&&
  page.includes('<link rel="canonical" href="'+b.url+'" />')&&
  !/<base\b|rel=["']next/i.test(page)&&(page.match(/<main\b/gi)||[]).length===1)
 const main=page.match(/<main [^>]*id="x-main"[^>]*>([^]*?)<\/main>/)?.[1]
 const heading='<h1>Bid Openings</h1>'
 check(main&&main.includes('<h2>Board of Miami County Commissioners</h2>')&&
  main.includes('201 West Main Street<br> Troy, OH 45373')&&
  main.split(heading).length===2&&!/pagination|load more|next page/i.test(main))
 const sections=main.split(heading)[1].split(/<div class="x-col [^"<>]*" id="sidebar">/)
 check(sections.length===2)
 const body=sections[0]
 const chunks=body.split('<div class="mco_ob_view_bid">')
 check(chunks.shift()===''&&chunks.length>0&&chunks.length<=100&&
  (main.match(/mco_ob_view_bid/gi)||[]).length===chunks.length&&
  (main.match(/view-bid\//gi)||[]).length===chunks.length)
 const ids=new Set(),open=[]
 for(const [i,chunk] of chunks.entries()){
  const parts=chunk.split('</p></div><br />')
  check(parts.length===2&&(i===chunks.length-1?parts[1]==='</div>'.repeat(8):!parts[1]))
  const match=parts[0].match(/^<h2>([^<>]{1,150})<\/h2><p>Begins: ([^<>]{1,24}) &minus; Ends: ([^<>]{1,24})<\/p><br><p>Bid Postings &minus; Commissioners Bid Postings<\/p><br><p><a href="https:\/\/www\.miamicountyohio\.gov\/view-bid\/\?bid=([1-9]\d{0,8})">Learn More<\/a>$/)
  check(match)
  const [,label,start,end,id]=match
  const title=label.replace(/&amp;/g,'&').replace(/&#(?:39|8217);/g,"'").trim()
  check(!ids.has(id)&&title&&title.length<=135&&
   !/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\bclosed\b|&(?:#\w+|\w+);/i.test(title))
  ids.add(id)
  const first=local(start),last=local(end)
  check(first<last)
  if(first<=now&&now<last)open.push(['Miami OH listing '+id,title,null,'/view-bid/?bid='+id,b.name])
 }
 // A blank page or only expired listings cannot verify an empty board.
 check(open.length)
 for(const args of open)add(...args)
}

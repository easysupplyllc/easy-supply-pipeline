// The board is the public source. External document references are only
// compared for changes in memory. Never follow them or publish them.
const check=ok=>{if(!ok)throw Error('layout')}
function rows(today){
 const ids=new Map(),files=new Set()
 return {
  put(record,file,identity=file){
   const {id,label,due,opening,revision}=record
   check(label&&!/[\x00-\x1f]|&#|\b(?:results|intent to|draft|expired|addend\w*|amend\w*|login|superseded)\b/i.test(label))
   const summary=JSON.stringify([label,due||opening,revision,file])
   if(ids.has(id)){
    check(ids.get(id).summary===summary)
    return
   }
   check(!files.has(identity))
   files.add(identity)
   ids.set(id,{...record,summary})
  },
  active:()=>[...ids.values()].filter(r=>(r.due||r.opening)>=today)
 }
}
// A single printed deadline governs the block before the bid tabs.
// Cross-check both boundaries so prior awards never become open offers.
export function cassRoad(page,day,clean,today,date,section){
 const start='<h3>Sealed bids are being accepted for the following until '
 check(page.split('<main').length===2&&page.split('</main>').length===2)
 const main=section(page,page.match(/<main\b[^>]*>/)?.[0]||'<main>','</main>')
 const block=section(main,start,'<h3>Bids have been accepted for the ')
 const m=/^((?:[1-9]|1[012]):[0-5]\d) ([ap])\.m\. ([A-Z][a-z]+ \d\d?, 20\d\d):<\/h3><p>([^]*)<\/p>$/.exec(block)
 check(m&&main.split('being accepted').length===2&&/^20\d\d season:<\/h3>/.test(main.split('<h3>Bids have been accepted for the ')[1]))
 const due=date(m[3],day),clock=m[1]+' '+m[2].toUpperCase()+'M',list=rows(today)
 const offers=m[4].split('<br />')
 check(offers.length<=60)
 for(const offer of offers){
  const hit=/^<strong><a href="https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{20,80})\/view\?usp=drive_link">(\d\d-\d\d) ([^<>]+)<\/a><\/strong>$/.exec(offer)
  check(hit)
  list.put({id:hit[2],label:clean(hit[3]),due,revision:clock,close:'Due '+clock},hit[1])
 }
 return list.active()
}
// UCA publishes openings. Leave the separate response cutoff unknown.
export function centralArkansas(page,day,clean,today,date,section){
 const body=section(page,'<div class="entry-content" itemprop="text">','</div></article></main>')
 check(body.includes('The UCA Procurement Office')&&body.includes('Competitive Sealed Bids:')&&
  body.includes('No bids or proposals will be accepted by fax or email.'))
 const tail=body.split('</ul>')
 check(tail.length===2&&!/Bid Number &amp; Description|Opening Date:|Status:/.test(tail[0]))
 const cards=tail[1].replace(/(?:<p>&nbsp;<\/p>)+$/,'').split('<p><strong>Bid Number &amp; Description: ')
 check(cards.shift()===''&&cards.length<=60)
 const list=rows(today)
 for(const card of cards){
  const parts=card.split('<br />')
  check(parts.length===8)
  const title=/^(UCA-\d\d-\d{3}) ([^<>]+)$/.exec(parts[0])
  const file=/^<a href="(https:\/\/drive\.google\.com\/file\/d\/[A-Za-z0-9_-]{20,80}\/view)">\1<\/a>$/.exec(parts[1])
  const stamp=/^<\/strong><strong>Opening Date: (.+)$/.exec(parts[2])
  const clock=/^ Opening Time: ((?:[1-9]|1[012]):[0-5]\d [ap]\.m\. central time)$/.exec(parts[3])
  check(title&&file&&stamp&&clock&&/^ Buyer: [^<>]{1,90}$/.test(parts[4])&&parts[5]===' Status: OPEN'&&
   parts[6]===' Notice of Award to:'&&parts[7]===' Date of Notice: </strong></p>')
  list.put({id:title[1],label:clean(title[2]),opening:date(stamp[1],day),revision:clock[1]},file[1])
 }
 return list.active()
}

// Dover prints the receipt date per row. Use its literal year even if
// the fiscal bid number suggests a different one. Past notices can linger.
export function dover(page,day,clean,today,date,section){
 const area=section(page,'<h1>Current Bids</h1>','Thank you for your interest in working with the City of Dover!')
 check(area.includes('Below you will see a list of currently posted bids.')&&
  area.split('<table').length===2&&area.split('</table>').length===2&&
  area.includes('<h2>Current Bids</h2><table ')&&page.split('<title>').length===2)
 const grid=section(area,'<tbody>','</tbody></table>')
 const [header,...body]=grid.split('<tr>')
 check(clean(header)==='Department: Bid #: Service Needed: Date Due:'&&
  header.split('<td ').length===5&&header.endsWith('</tr>')&&body.length&&body.length<=60&&
  grid.split('</tr>').length===body.length+2&&area.split('/Tabs/Index/').length===body.length+1)
 const list=rows(today)
 for(const row of body){
  const cells=[...row.matchAll(/<td style="width: [\d.]+%;(?: text-align: center;)?">([^]*?)<\/td>/g)]
  check(cells.length===4&&cells.map(c=>c[0]).join('')+'</tr>'===row)
  const [department,route,subject,receipt]=cells.map(c=>c[1])
  const dept=/^<strong>([A-Za-z &.-]{2,70})<\/strong>$/.exec(department)
  const file=/^<a href="https:\/\/publicrecords\.dover\.nh\.gov\/Tabs\/Index\/([1-9]\d{2,8})\/public\/1\/deptnum\/3\/cab\/Bids_and_Requests_for_Proposal">(B\d{5})<\/a>$/.exec(route)
  const text=/^<p style="text-align: center;"><strong><span>([^<>]+)<\/span><\/strong><\/p>$/.exec(subject)
  const when=/^<p style="text-align: center;"><strong>(\d\d?\/\d\d?\/)(\d\d)<\/strong><\/p><p style="text-align: center;"><strong>((?:1[012]|[1-9]):[0-5]\d [AP]M)<\/strong><\/p>$/.exec(receipt)
  check(dept&&file&&text&&when&&!/cancel|withdraw|closed|award|postpon|rescind|@|https?:|www\.|ignore |prompt/i.test(text[1]))
  const due=day(when[1]+'20'+when[2])
  check(due)
  list.put({id:file[2],label:clean(text[1]),due,close:'Due '+when[3],revision:when[3]},file[1]+'|'+dept[1],file[1])
 }
 return list.active()
}

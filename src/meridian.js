// Meridian publishes open and closed accordions together. The panel number
// changes when new notices arrive. Use its named heading within the issue
// year, never the position or a linked consultant's URL, as a local key.
const check=ok=>{if(!ok)throw Error('layout')}
export const meridianUrl='https://www.meridian.mi.us/your-government/requests-for-proposals-bids/'
const titleText=s=>s.replaceAll('&#x2010;','-').replaceAll('&amp;','&').trim()
const slug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
export function meridian(page,day,clean){
 const sections=page.split('<section ')
 const open='<h6 class="heading c3-heading " >Open RFPs</h6>'
 const closed='<h6 class="heading c3-heading " >Closed RFPs</h6>'
 const pos=sections.findIndex(s=>s.includes(open))
 check(page.includes('<title>Requests For Proposals &amp; Bids | Meridian Township</title>')&&
  page.includes('<link rel="canonical" href="'+meridianUrl+'" />')&&page.split('rel="canonical"').length===2&&
  page.includes('<h1 class="heading main base-heading">Requests For Proposals & Bids</h1>')&&
  pos>0&&sections[pos+1]?.includes(closed)&&page.split('Open RFPs').length===2&&page.split('Closed RFPs').length===2)
 const section=sections[pos]
 const [head,...cards]=section.split('<p class="tab " >')
 check(section.endsWith('</section>')&&head.includes(open)&&cards.length&&cards.length<=40)
 for(const marker of ['anchored-accordion-item','data-anchor-name=','class="info repeatable-content','Start Date:','Close Date:'])
  check(section.split(marker).length===cards.length+1)
 const seen=new Set()
 return cards.map((card,i)=>{
  const m=/^<a class="nav-link nav-button-link anchored-accordion-item collapsed" data-toggle="collapse" href="#(collapse_[a-f0-9-]{36}_(\d+))" data-anchor-name="([^"<>]+)" data-legacy-name="[^"<>]+" aria-expanded="false" aria-controls="\1" role="button">([^<>]+)<\/a><\/p><div id="\1" class="info repeatable-content collapse "><div class="text"><p><strong>Department:<\/strong> [^<>]+<br><strong>Start Date:<\/strong> (\d{1,2}\/\d{1,2}\/20\d\d)<br><strong>Close Date:<\/strong> (\d{1,2}\/\d{1,2}\/20\d\d) at ((?:1[012]|0?[1-9]):[0-5]\d [ap]m)<\/p>/i.exec(card)
  check(m&&m[2]===String(i+1))
  const label=titleText(m[4]),name=slug(label),posted=day(m[5]),due=day(m[6]),clock=m[7].toUpperCase()
  check(/^[A-Za-z0-9][A-Za-z0-9 .,'&():/-]{3,119}$/.test(label)&&!/&\w+;/.test(label)&&
   name.length>=4&&slug(titleText(m[3]))===name&&!seen.has(name)&&posted&&due&&due>=posted&&
   Date.parse(due)-Date.parse(posted)<=180*86400000)
  seen.add(name)
  // Exclude accordion wrappers so inserting a sibling cannot renew
  // an unchanged review. Keep link changes in the private digest.
  const tail='</div></div>'+(i===cards.length-1?'</div></div></div></section>':'')
  check(card.endsWith(tail))
  const body=card.slice(m[0].length,-tail.length)
  check(!/<\/?div\b/i.test(body))
  const text=clean(body)
  check(/<a href="(?:\/media\/[a-z0-9_-]+\/[a-z0-9_.-]+\.pdf|https:\/\/www\.abonmarche\.com\/bids\/)"/i.test(body)&&
   !/\b(?:cancel\w*|withdraw\w*|postpon\w*|retract\w*|closed|awarded|rescinded|extended|superseded|no longer accepting|RFI)\b/i.test(label+' '+text))
  // If a narrative repeats the response cutoff, require agreement with
  // the header. Construction dates and question deadlines are unrelated.
  const date=new Date(due).toLocaleDateString('en-US',{dateStyle:'full',timeZone:'UTC'})
  for(const match of text.matchAll(/\b(?:proposals are due|until) ([^.]{1,90})/gi)){
   const value=match[1].replace(/,? (?:by|at) /i,' ').replace(/ local time$/i,'').toUpperCase()
   check(value===date.toUpperCase()+' '+clock)
  }
  return {id:'Meridian-'+posted.slice(0,4)+'-'+name,label,posted,due,revision:clock,summary:posted+' '+body,
   mandatory:/\bmandatory\b/i.test(text)}
 })
}

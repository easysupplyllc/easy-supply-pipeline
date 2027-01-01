// Only public SPARC purchasing notices in the available section.
// Ignore recaps, non-consortium postings and all contact fields.
const url='https://www.resa.net/administrative-support/purchasing/request-for-proposal/'
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function stamp(value,day){
 const m=/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), ([A-Z][a-z]+\.?) (\d\d?), (20\d\d)$/.exec(value)
 check(m)
 const month=months.findIndex(n=>m[2]===n||m[2]===n.slice(0,3)+'.')+1
 const iso=day(month+'/'+m[3]+'/'+m[4])
 check(iso&&new Date(iso).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long'})===m[1])
 return iso
}
export function wayneResa(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='wresa'&&b.state==='MI'&&b.url===url&&b.limited===true&&!b.fips&&!b.site&&b.name==='Wayne RESA · SPARC consortium')
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&page.split('rel="canonical"').length===2&&
  page.includes('<link href="'+url+'" rel="canonical" />')&&
  page.includes('<title>Request for Proposal - Purchasing, RFPs and Approved Contracts - Administrative Support - Wayne RESA</title>'))
 const start=page.split('<h2>Available Bid Opportunities</h2>')
 check(start.length===2&&page.split('<h2>Previous Proposals</h2>').length===2)
 const parts=start[1].split('<h2>Previous Proposals</h2>')
 check(parts.length===2&&!/<h[1-3]\b(?!>)|<(?:del|strike|s)\b|text-decoration:\s*line-through/i.test(parts[0]))
 const entries=parts[0].split('<h3>')
 check(entries.shift()==='<p><br></p>'&&entries.length<=60)
 const ids=new Set()
 for(const entry of entries){
  const pair=entry.split('</h3>')
  check(pair.length===2)
  const [subject,body]=pair
  if(!/\bSPARC\b/i.test(clean(entry)))continue
  const title=clean(subject)
  check(/^[A-Za-z][a-zA-Z ,()&/'-]+ on behalf of the SPARC Consortium$/.test(title)&&publishable(title)&&title.length<=145&&
   !/cancel|rescind|withdraw|postpon|amend|addend|suspend|reject|closed|award|revis|extend|supersed|correction|�/i.test(clean(entry)))
  const links=[...body.matchAll(/<a href="(\/downloads\/purchasing\/[a-zA-Z0-9_.-]+\.(?:docx|xlsx|pdf))" target="_blank" aria-label="([^"<>]+) \(opens in new window\)"><span class="fa-fw fa-solid fa-file-(?:word|excel|pdf) vp-icon"><\/span>\2<\/a>/g)]
  check(links.length&&links.length===body.split('href="/downloads/').length-1&&
   links.length===body.split('<a ').length-1-(body.includes('href="mailto:')?1:0)&&
   new Set(links.map(m=>m[1])).size===links.length)
  const references=links.map(m=>m[2].match(/\bWRESA-\d{1,4}-20\d\d-20\d\d-(?:0[1-9]|1[012])\b/g)||[]).flat()
  const id=references[0]
  check(references.length===1&&links[0][2].includes(id)&&links[0][2].includes('SPARC')&&
   links[0][1].split(/[_./]/).includes(id.toLowerCase())&&!ids.has(id))
  ids.add(id)
  const text=clean(body.replace(/<ul>[^]*?<\/ul>/g,''))
  const receipt=/Proposals are due (?:on )?([^<>]{12,36}?),? by (1[012]|[1-9])(?::([0-5]\d))? ([ap])\.m\.? (EST|EDT)\.(?: Proposals to be submitted electronically to: .+)?$/.exec(text)
  const intent=/A Letter of Intent to Bid is due (.{12,36}?)\. Supplier questions are due /.exec(text)
  const questions=/Supplier questions are due (.{12,36}?, 20\d\d)\./.exec(text)
  check(receipt&&questions&&Number(!!intent)===(text.match(/intent/gi)||[]).length&&
   text.split('Proposals are due').length===2&&(text.match(/\bdue\b/gi)||[]).length===(intent?3:2)&&
   (text.match(/\b20\d\d\b/g)||[]).length===(intent?3:2))
  const due=stamp(receipt[1],day),ask=stamp(questions[1],day),letter=intent?stamp(intent[1],day):''
  const clock=receipt[2]+':'+(receipt[3]||'00')+' '+receipt[4].toUpperCase()+'M '+receipt[5]
  const zone=new Date(due+'T17:00:00Z').toLocaleTimeString('en-US',{timeZone:'America/New_York',timeZoneName:'short'})
  check(zone.endsWith(' '+receipt[5])&&letter<=ask&&ask<=due&&Date.parse(due)-Date.parse(today)<=366*86400000)
  if(due<today)continue
  summaries?.set(id,JSON.stringify([title,links.map(m=>m.slice(1,3)),letter,ask,due,clock]))
  add(id,title,due,url,'Wayne RESA',null,[letter||'-',ask,clock].join('|'))
 }
}

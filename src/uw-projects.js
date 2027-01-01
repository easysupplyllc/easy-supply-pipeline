// Universities of Wisconsin construction only. A single project can
// have a separate abatement package and two other bid deadlines.
// No forms, plan-holder information or document requests.
const url='https://www.wisconsin.edu/procurement/construction/'
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function date(s,day){
 const m=/^([A-Z][a-z]+) (\d{1,2}), (20\d\d)$/.exec(s)
 const d=m&&day((months.indexOf(m[1])+1)+'/'+m[2]+'/'+m[3])
 check(d)
 return d
}
export function uwProjects(b,html,add,at,day,clean,publishable){
 check(b.key==='uwprojects'&&b.name==='Universities of Wisconsin · construction bids'&&b.state==='WI'&&
  b.url===url&&b.limited===true&&!b.fips&&!b.site)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const page=html.replace(/<!--[^]*?-->|<(script|style|form)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&page.includes('<title>Design &amp; Construction Opportunities | Procurement</title>')&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&!/<(?:template|base)\b/i.test(page))
 const parts=page.split('<h2>Construction Projects</h2>')
 check(parts.length===2)
 const end=parts[1].split('<h2>Consultant, Architect and Engineer Services – Request for Qualifications</h2>')
 check(end.length===2)
 const cards=end[0].split('<h3 class="cfct-mod-title ">')
 check(cards.length>1&&cards.length<=81&&cards.length===end[0].split(/<table\b/i).length&&
  cards.length===end[0].split(/<h3\b/i).length&&!/<table\b/i.test(cards.shift()))
 const seen=new Set()
 for(const card of cards){
  const h=/^([^<>]+)<\/h3>/.exec(card),title=h&&clean(h[1])
  check(title&&publishable(title)&&/^[A-Za-z0-9][A-Za-z0-9 .,'():&/-]{2,105}$/.test(title)&&
    !/cancel|withdraw|postpon|suspend|award|closed|on hold|rescind|extended to|&[#\w]+;/i.test(clean(card)))
  const sections=card.split('<table width="535"><tbody>')
  check(sections.length===2&&sections[0].includes('>Overview</button>')!==sections[0].includes('>Bid Overview</button>'))
  const table=sections[1].split('</tbody></table>')
  check(table.length===2&&!/Bid Due Date|Project ID:/i.test(table[1]))
  const rows=table[0].split('</tr>')
  check(rows.pop()===''&&rows.length>=6&&rows.length<=10)
  const data=rows.map(row=>{
   const pair=/^<tr><td>((?:<\/?p>|[^<>])+)<\/td><td>((?:<\/?p>|[^<>])+)<\/td>$/.exec(row)
   check(pair)
   return [clean(pair[1]),clean(pair[2])]
  })
  function take(field){
   const cell=data.shift()
   check(cell?.[0]===field&&cell[1])
   return cell[1]
  }
  // The RFQ section can mark a past initial deadline as ongoing.
  // No remaining cutoff is inferred from its status.
  if(sections[0].includes('>Overview</button>')){
   check(title.includes('RFQ')&&data.some(r=>r[0]==='Statement of Qualifications Initial Due Date')&&
    !data.some(r=>/Bid Due Date/i.test(r[0])))
   continue
  }
  const project=/^UWSA Project No\. ([A-Z]-\d\d-\d{3})(?: [A-Za-z -]+ Project No\. [0-9-]+)?$/.exec(take('Project ID:'))
  const campus=take('Institution:')
  check(project&&/^UW-[A-Za-z][A-Za-z -]{2,50}$/.test(campus))
  take('Location:')
  take('Construction Estimate:')
  const questions=date(take('Bid Document Question Due Date:'),day)
  const last=data.pop()
  check(last?.[0]==='Date Posted:'&&data.length)
  const posted=date(last[1],day)
  check(posted<=today&&posted<=questions)
  const updated=/>Addenda: Last Updated [^<>]+<\/button>/.test(table[1])
  check(updated===/Addendum [0-9]+/i.test(clean(table[1])))
  for(const [label,value] of data){
   const stage=/^(AAC|MEP|GPC) Bid Due Date:$/.exec(label)?.[1]
   const m=/^(.+) @ ((?:1[0-2]|[1-9]):[0-5]\d)(am|pm) CT$/.exec(value)
   check(stage&&m)
   const due=date(m[1],day),id=project[1]+' '+stage
   check(questions<=due&&Date.parse(due)-Date.parse(today)<=366*86400000&&!seen.has(id))
   seen.add(id)
   if(due>=today)add(id,stage+' construction · '+title,due,url,campus,posted,updated?'Addenda':'',m[2]+' '+m[3].toUpperCase())
  }
 }
}

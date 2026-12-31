import {mataBuyer,mataUrl} from '../public/memphis.js'

const check=ok=>{if(!ok)throw Error('layout')}
// The page mixes current links and older notices. Sample the first eight
// distinct numbered groups only. Numbers are identifiers, never dates.
// Hash link changes, but don't publish attachment paths or follow them.
export function memphis(b,html,add,clean,publishable,summaries){
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(b.key==='tnmata'&&b.url===mataUrl&&b.name===mataBuyer&&b.state==='TN'&&b.limited===true&&
  !/<(?:template|base)\b/i.test(page)&&page.endsWith('</html>')&&
  page.includes('<head id="head"><title> Doing Business - About Us | MATATransit.com </title>')&&
  page.includes('<h1>Doing Business</h1>')&&page.includes('Memphis Area Transit Authority (MATA)'))
 const sections=page.split('<h2>Current Opportunities</h2>')
 const [body,tail,...extra]=(sections[1]||'').split('<p>For companies interested in becoming vendors with MATA,')
 check(sections.length===2&&tail&&extra.length===0&&body.includes('Bid Tabulation -'))
 const intro='PDF links to download current Solicitations issued from MATA&#39;s Purchasing Department.</p>'
 const parts=body.split(intro)
 check(parts.length===2&&!/<a\b/i.test(parts[0]))
 const groups=new Map(),files=new Set(),codes=new Set()
 let group,boundary=false
 const links=parts[1].split('<a ')
 const gap=s=>check(!s.replace(/<\/?(?:p|div)>|<br \/>|&nbsp;| /g,''))
 gap(links.shift())
 for(const link of links){
  const m=/^href="(\/assets\/2\/6\/[A-Za-z0-9_,.-]{1,160}\.(pdf|xlsx))">([^<>]{5,200})<\/a>/.exec(link)
  check(m&&!files.has(m[1])&&!m[1].includes('..')&&!/&(?!amp;|nbsp;|#39;)/.test(m[3]))
  files.add(m[1])
  const title=clean(m[3])
  check(publishable(title)&&!/(?:cancel|withdraw|closed|award|rescind|postpon|reject|sole source|supersed|retract|tabulation|�)/i.test(title))
  const match=/^(?:(?:BID COST FORM|ADDENDUM I Q&A|ADDENDUM 2-|Q&A for) ?)?((?:IFB|RFP) (\d{6}[A-Z]{2})) (.+)$/.exec(title)
  check(match)
  const [,id,number,label]=match
  if(group?.id!==id){
   check(!codes.has(number)&&title.startsWith(id+' ')&&m[2]==='pdf'&&m[1].includes(number)&&
    !/addendum|amendment|bid form|proposal form|Q&A/i.test(label)&&label.length<=115)
   if(groups.size===8){boundary=true;break}
   group={id,label,files:[],amendments:new Set()}
   codes.add(number)
   groups.set(id,group)
  }else{
   const base=id+' '+group.label
   const suffix=title.startsWith(base+' - ')?title.slice(base.length+3):''
   const amendment=/^ADDENDUM ([1-9]\d?)$/.exec(suffix)
   if(amendment){
    check(m[2]==='pdf'&&!group.amendments.has(+amendment[1]))
    group.amendments.add(+amendment[1])
   }else check(['BID FORM','PROPOSAL FORM','Q&A'].includes(suffix)||
    ['BID COST FORM ','ADDENDUM I Q&A ','ADDENDUM 2- ','Q&A for '].some(prefix=>title===prefix+base||title===prefix+base.replace(' (SIT)','')))
  }
  group.files.push([title,m[1]])
  gap(link.slice(m[0].length))
 }
 check(boundary)
 for(const {id,label,files,amendments} of groups.values()){
  const numbers=[...amendments].sort((a,b)=>a-b)
  check(numbers.every((n,i)=>n===i+1))
  summaries?.set(id,JSON.stringify(files.sort()))
  add(id,label,null,mataUrl,mataBuyer,null,numbers.length?'Addenda '+numbers.join(','):'')
 }
}

// Index addenda have their own synthetic codes and can disagree on dates.
// Bind only addenda actually named by the live issuer. Keep the original
// links and individual dates. A parked project never supplies a deadline,
// creates work, or receives a decision through this comparison.
export function memphisChecks(source){
 const byTitle=new Map(),matches=new Map()
 if(source?.url===mataUrl&&source.pages===1&&source.refreshed===1&&
    source.health?.condition==='current'&&!source.health.manualHold&&!source.health.failures){
  for(const row of source.items){
   const m=/^Addenda (\d+(?:,\d+)*) [a-f0-9]{64}$/.exec(row.rev)
   if(!m||row.due||row.href!==mataUrl||row.buyer!==mataBuyer||row.missingSince||
      source.items.filter(x=>x.id===row.id).length!==1)continue
   for(const n of m[1].split(','))byTitle.set(row.id+' '+row.label+' - ADDENDUM '+n,{row,addendum:+n})
  }
 }
 return {
  observe(feed,item){
   if(!byTitle.size||feed.key!=='gc'||feed.status!=='updated'||feed.health?.stale||feed.health?.manualHold||
      feed.pages&&feed.pages!==feed.refreshed||item.state!=='TN'||item.buyer!=='Tennessee · verify issuer'||!item.due||
      item.missingSince||item.indexVersions||item.indexUnavailable||!/^GC-\d{17}$/.test(item.id)||
      item.href!=='https://www.governmentcontracts.us/government-contracts/opportunity-details/'+item.id.slice(3)+'.htm')return
   return byTitle.get(item.label)
  },
  bind(job,match){
   if(job.type!=='screen'||job.project||job.elapsed||job.reusedIndex||job.indexHistoryGap)return
   if(!matches.has(match.row))matches.set(match.row,new Map())
   matches.get(match.row).set(job,match.addendum)
  },
  async group(jobs,fingerprint){
   if(!matches.size)return jobs
   const merged=new Set()
   for(const [row,peers] of matches){
    const copies=jobs.filter(j=>peers.has(j)&&!j.deadlineChecks&&!j.indexChecks)
     .sort((a,b)=>peers.get(a)-peers.get(b)||a.key.localeCompare(b.key))
    if(!copies.length||copies.length>8||new Set(copies.map(j=>j.href)).size!==copies.length)continue
    const original=jobs.find(j=>j.feed==='tnmata'&&j.id===row.id)
    if(original&&(original.project||original.type!=='verify date'))continue
    const {id,buyer,label,href,rev}=row
    const key=await fingerprint(['MATA addenda',id,label,rev,original?.key,copies.map(j=>j.key)])
    const deadlineChecks=[{feed:'tnmata',buyer,href,due:null},...copies.map(j=>({
     feed:'gc',href:j.href,due:j.due,addendum:peers.get(j),indexEvidence:j.indexEvidence
    }))]
    for(const j of copies)merged.add(j)
    if(original)merged.add(original)
    jobs.push({type:'verify date',feed:'tnmata',id,buyer,label,href,key,due:null,deadlineChecks,
     fit:Math.max(original?.fit||0,...copies.map(j=>j.fit)),promo:copies.some(j=>j.promo),
     note:'MATA lists the addenda without a cutoff. Verify the solicitation number and latest deadline in the issuer documents. Index dates are unconfirmed.'})
   }
   return jobs.filter(j=>!merged.has(j))
  }
 }
}

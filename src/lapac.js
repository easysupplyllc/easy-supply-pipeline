// LaPAC department 1 is State Procurement, not every Louisiana agency.
// Keep the official list as the source, including its amendment context.
// Never navigate Help popups or interpret bid opening as a response cutoff.
const root='https://wwwcfprd.doa.louisiana.gov/osp/lapac/dspBid.cfm?search=department&term='
const offices=new Map([
 ['lapac',{term:1,name:'Louisiana State Procurement',heading:'*** State Procurement ***',code:/^(?:Doc)?\d{10}$/}],
 ['county22033',{term:102,fips:'22033',name:'East Baton Rouge Parish, LA',heading:'Non State - East Baton Rouge City Parish Purchasing',code:/^20008-[A-Z0-9]+(?:-[A-Z0-9]+){0,6}$/}],
 ['county22103',{term:185,fips:'22103',name:'St. Tammany Parish, LA',heading:'Non State - St. Tammany Parish Government',code:/^923456-\d{2}-\d{1,4}-\d{1,2}$/}],
 ['county22051',{term:9,fips:'22051',name:'Jefferson Parish, LA',heading:'Non State - Jefferson Parish Purchasing Department',code:/^JPP-(?:Bid|SOQ)Event#\d{1,7}$/i}]
])
function office(b){
 const o=offices.get(b.key)
 if(o&&b.url===root+o.term&&b.fips===o.fips&&b.format==='lapac'&&
    b.state==='LA'&&b.limited===true&&b.name===o.name)return o
}
export function lapacCode(b){return office(b)?.fips}
function check(value){if(!value)throw Error('layout')}
// Read only an actual, single double-quoted href. Skip quoted
// attribute contents so a title or data attribute cannot stand in.
function destination(tag){
 let link
 for(const m of tag.matchAll(/"[^"]*"|'[^']*'|\shref\s*=\s*(?:"([^"]*)")?/gi)){
  if(m[0][0]!==' ')continue
  check(link===undefined&&m[1])
  link=m[1]
 }
 check(link)
 return link
}
// A withdrawal can appear only on an amendment. Read inline emphasis
// as part of the same word, but keep line breaks between status words.
// A request for a voided check is not a voided solicitation.
function withdrawn(text){
 const fragment=text.split(/<strong>(?:Original|Addendum \d+):/i)[0]
  .replace(/&(?:nbsp|#160|#xa0);/gi,' ')
  .replace(/[\u00ad\u200b]|&(?:shy|ZeroWidthSpace|#0*(?:173|8203)|#x0*(?:ad|200b));/gi,'')
 // Line breaks may divide a word or separate two words. Keep both
 // interpretations confined to the status, never document references.
 const plain=fragment.replace(/<br\s*\/?>/gi,' ')
 // Flattening a wrapped refusal can discard a restriction after
 // terminal punctuation. Evaluate those clauses with line context.
 const inline=plain===fragment&&!/[.!]/.test(fragment)
 return heldStatus(plain.replace(/<[^>]*>/g,'').trim(),inline)||
  heldStatus(fragment.replace(/<[^>]*>/g,'').trim(),inline)||
  heldStatus(plain.replace(/<[^>]*>/g,' ').replace(/ +/g,' ').trim(),inline)||
  heldWords.test(text)||statusLines(fragment)
}
// Some breaks split a status word while adjacent breaks separate
// words. Join fragments only for the status vocabulary. Do not
// change the title, references or the text of the document links.
const statusParts=new RegExp('\\b(?:'+[
 'solicitation','event','bids','bid','rfp','rfq','itb','is','has','been',
 'voided','retracted','re-opened','re-opening','re-open','reopened','reopening','reopen',
 'reinstatement','reinstated','no','longer','accepting','accepted','for','of',
 'responses','proposals','offers','are','closed','awarded','suspended','suspension',
 'acceptance','bidding','resumed','resumption','restarted','ended','stopped','have','being','again','will','be','we',
 'see','not','further','any','more','accept','resumes','resume','restart','later','prior','beyond','without','unless','except',
 'by','via','through','from','with','at','in','using','over','after','before','until',
 'the','this','fax','email','e-mail','mail','portals','portal','telephone','phone','person','post','courier','online','websites','website','web',
 'systems','system','software','registration',
 'hand','delivery','per','on','electronic','electronically','submissions','submission','format','only','means','transmissions','transmission'
].map(word=>[...word].join('[\\x00\\n]?')).join('|')+')\\b','gi')
// Match the same scoped subject at a clause break and after wrapping.
// A reference to reopening the bid portal is not a restarted bid.
// Match the complete channel name, including a wrapped qualifier,
// before treating "bid" or "event" as the subject of a restart.
const channelNoun=String.raw`(?!(?:\s+(?:delivery|submission|registration|electronic|online)){0,3}\s+(?:portals?|websites?|systems?|software)\b)`
const restartSubject=String.raw`(?:for\s+(?:the\s+)?(?:bids|responses|offers|proposals)|(?:of\s+)?(?:the\s+)?(?:bid|event|solicitation|rfp|rfq|itb)${channelNoun}|(?:of\s+)?the\s+acceptance\s+of\s+(?:bids|responses|offers|proposals))\b`
// A bracket can begin a separate status after a parenthesized time
// zone. Only consume it before an explicit bid restart.
const restartBreak=new RegExp(String.raw`(?:[:;,–—]| - |^|\n)\s*(?:[(\[]\s*){0,2}(?=(?:re-?open(?:ed|ing)?|reinstat(?:ed|ement))\s+${restartSubject})`,'gi')
const restartStatus=new RegExp(String.raw`^(?:re-?open(?:ed|ing)?|reinstat(?:ed|ement))(?=$|[.!:,]|\s+${restartSubject})`,'i')
// Keep real line starts after rejoining split status words. A title
// may precede the status. Inline emphasis alone never starts a line.
function statusLines(fragment){
 const lines=fragment.replace(/&(?:[nm]dash|#0*821[12]|#x0*201[34]);/gi,'—')
  .replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,'\0')
  .replace(/[\0\n]+/g,part=>part.includes('\n')?'\n':'\0')
  .replace(statusParts,word=>word.replace(/[\0\n]/g,''))
  .replace(/[ \0]+/g,' ')
  // A second status need not start on a new HTML line. Split only
  // before a status subject, after joining words broken by markup.
  // A colon introducing a method ("by: fax") stays with its label.
  .replace(/(?:[:;,–—]| - )\s*(?=(?:we|no|bidding|bid\s+acceptance|acceptance|responses|bids|proposals|offers|resumption|suspension|reinstatement)\b)/gi,'\n')
  // Split a reopening only with an explicit bid subject. A road or
  // payment portal can also reopen between two delivery clauses.
  .replace(restartBreak,'\n')
  // Use the same concrete delivery check for periods within a line
  // as for a full stop followed by an explicit break.
  .replace(/([.!]) +(?=[a-z])/gi,'$1\n')
  // Adjacent sentences may lose the space at an inline tag. Limit
  // unspaced splits to status subjects and delivery qualifications.
  .replace(/[.!](?=[a-z])/gi,(mark,p,text)=>{
   const next=text.slice(p+1)
   return channel.test(next)||/^(?:we|no|bidding|bid|acceptance|responses|bids|proposals|offers|resumption|suspension|reinstatement|re-?open(?:ed|ing)?|electronically)\b/i.test(next)?mark+'\n':mark
  })
  .split('\n').map(s=>s.trim()).filter(Boolean)
 // A separator sometimes occupies a line of its own. Look through
 // only that separator, never across a later independent status.
 // An adverb on its own can qualify acceptance. Do not consume
 // a separate direction such as "Electronically sign this form".
 const adverb=line=>/^(?:[:;,–—-]\s*)?electronically(?: only)?[.!]?$/i.test(line)
 const qualifier=i=>/^[:;,–—-]$/.test(lines[i])?lines[i+1]:lines[i]
 const qualified=i=>channel.test(qualifier(i))||adverb(qualifier(i))
 // A terminal mark can precede a wrapped channel limitation.
 // Keep the line boundary so an independent restart is still seen.
 for(let i=0;i<lines.length;i++)if(/[.!]$/.test(lines[i])&&qualified(i+1)){
  // A delivery label can end in a colon or dash on its own
  // line. Still require a named method immediately after it.
  const next=lines.slice(i+1,i+7).join(' ').replace(/^[:;,–—-]\s*/,'')
   .replace(/^(by|via|through|using|over|in)\s*[:–—-]\s*/i,'$1 ')
  // "For more information" after a full stop is a new sentence.
  // Require a concrete channel or condition to override punctuation.
  if(adverb(qualifier(i+1))||
     /^(?:(?:by|via|through|using|over|in) (?:the |this )?(?:mail|fax|e-?mail|portal|(?:tele)?phone|person|post|courier|online|web|hand delivery|electronic (?:mail|submissions?|format|portal|means|transmissions?))|unless|without|except)\b/i.test(next))
   lines[i]=lines[i].slice(0,-1)
 }
 // Inspect short wrapped phrases without building every possible
 // suffix. Keep qualifications such as "for traffic" on the next line.
 return lines.some((line,i)=>{
  // A wrapped subject can qualify a bare reopening. An explicit
  // "for bids" or issuer reference still takes precedence.
  if(/^re-?open(?:ed|ing)?[.!]?$/i.test(line)&&
     /\b(?:road|highway|bridge|payment portal)$/i.test(lines[i-1])&&
     !/^(?:for\s+)?(?:bids?|responses|proposals|offers|event|solicitation|rfp|rfq|itb)\b/i.test(lines.slice(i+1,i+3).join(' ')))return false
  // A notice can follow a wrapped cessation. Check each complete
  // phrase, retaining the next line when it limits just one channel.
  let phrase=''
  // Longest refusal has nine words. Include the following line
  // so the fallback cannot drop a qualifier at the window edge.
  for(let j=i;j<Math.min(i+10,lines.length);j++){
   phrase+=(j===i?'':' ')+lines[j]
   if(cessation.test(phrase)&&!qualified(j+1))return true
  }
  if(heldStatus(phrase))return true
  if(qualified(i+1))return false
  return heldStatus(line)
 })
}
const channel=/^(?:[:;,–—-]\s*)?(?:for|of|by|via|through|from|with|at|in|on|using|over|per|after|before|until|later|prior|beyond|without|unless|except)\b/i
// A future refusal can concern all responses, or only late or
// nonconforming ones. Match complete clauses, never derive a cutoff.
const replies='(?:bids|responses|proposals|offers)'
const cessation=new RegExp('^(?:'+[
 'no longer accepting '+replies,
 'no (?:further |more )?'+replies+' will be accepted',
 'we (?:will (?:not|no longer) (?:accept|be accepting)|are (?:not|no longer) accepting) (?:any )?(?:more |further )?'+replies,
 replies+' (?:will (?:no longer|not) be|(?:are )?no longer(?: being)?) accepted',
 '(?:bid acceptance|acceptance of '+replies+') (?:has )?(?:stopped|ended)'
].join('|').replaceAll(' ','\\s+')+')(?:[.!]|$|\\s*[:;,–—-]\\s*(?=see\\b))','i')
const heldWords=/cancel|withdraw|rescinded|postpon|suspend|\b(?:closed|awarded)\b/i
function heldStatus(status,checkCessation=true){
 // Reopening language requires issuer review even if the earlier
 // withdrawal has disappeared from this copy of the list.
 return heldWords.test(status)||
  /^we (?:(?:will (?:resume|restart)|(?:have )?(?:resumed|restarted)) accepting (?:bids|responses|proposals|offers)|are accepting (?:bids|responses|proposals|offers) again)\b/i.test(status)||
  /^(?:bidding|bid acceptance|acceptance of (?:bids|responses|proposals|offers))\s+(?:(?:has )?(?:resumed|restarted)|resumes|will resume|(?:is |has been )?reinstated)\b/i.test(status)||
  /^(?:reinstatement|resumption|suspension) of (?:bidding|bid acceptance|acceptance of (?:bids|responses|proposals|offers))\b/i.test(status)||
  /^(?:bids|responses|proposals|offers)\s+(?:are (?:being )?|have been |will be )?accepted again\b/i.test(status)||
  /\b(?:bid|event|solicitation|rfp|rfq|itb)\s+(?:(?:is|has been)\s+)?(?:voided|retracted|suspension|re-?open(?:ed|ing)?|reinstated)\b/i.test(status)||
  restartStatus.test(status)||
  checkCessation&&cessation.test(status)
}
function date(s){
 const m=s.match(/^(\d\d)\/(\d\d)\/(20\d\d)$/)
 check(m)
 const iso=m[3]+'-'+m[1]+'-'+m[2]
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
 return iso
}
function description(s,o){
 const first=title(s)
 // Jefferson wraps the commodity onto a second line. East Baton Rouge
 // uses that space for conditions, which must not become a deadline.
 const extra=s.split('<strong>Original:')[0].split(/<br\s*\/>/i).slice(1).map(x=>x.trim()).filter(Boolean)
 if(o.term===102&&extra.some(x=>/mandatory/i.test(x)))return first+' · Check mandatory event'
 if(o.term!==9||!extra.length||/cancel/i.test(s))return first
 // A separate status may follow the wrapped commodity. Validate
 // the commodity as usual and leave all row and document checks intact.
 check(extra.length===1||withdrawn(s)&&withdrawn(extra.slice(1).join('<br />')))
 const full=first+' '+title(extra[0])
 return full.length<=135?full:full.slice(0,133)+' …'
}
function title(s){
 const value=s.split(/<br\s*\/>/i)[0].replace(/^<span class="TC">([^<]+)<\/span>$/,'$1')
  .replace(/&#x(23|2a|2f|27|28|29|3a);/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
  .replaceAll('&ndash;','–').replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&rsquo;',"'").trim()
 check(value&&value.length<=120&&!/[<>@�]|&(?:#?\w+);|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}/i.test(value))
 return value
}
export function lapac(b,html,add,at,summaries){
 const o=office(b)
 check(o)
 const url=b.url
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</html>')&&page.includes('<title>LaPAC Solicitations</title>')&&
  page.includes('Louisiana Procurement and Contract Network (LaPAC)')&&
  page.includes('>'+o.heading+'</h3>')&&(page.match(/<h3\b/gi)||[]).length===1&&!/<base\b/i.test(page))
 const obscured=/\bhidden\b|display\s*:\s*none|visibility\s*:\s*hidden/i
 check(!obscured.test(page.match(/<h3\b[^>]*>.*?<\/h3>/i)?.[0]||''))
 const tables=[...page.matchAll(/<table class="bid">(.*?)<\/table>/g)]
 check(tables.length===1)
 const body=tables[0][1],header=body.slice(0,body.indexOf('</tr>')+5)
 const labels=['Bid Number','Description','Date Issued','Bid Open Date/Time','Help']
 const visible=value=>value.replace(/<[^>]*>/g,' ').replace(/ +/g,' ').trim()
 check(visible(header)===labels.join(' '))
 // Require the two actual sort destinations. A second department
 // link or a data-href alongside a substituted URL cannot confirm scope.
 const sorts=[...header.matchAll(/<a\s[^>]*>/gi)].filter(m=>/dspBid\.cfm/i.test(m[0]))
 // Some sort controls use icons. Bind the destination to the
 // enclosing column even when the label sits beside the anchor.
 const columns=[...header.matchAll(/<(th|td)\b[^>]*>(.*?)<\/\1>/gi)]
 check(sorts.length===2&&columns.length===labels.length&&!obscured.test(header)&&
  columns.every((column,i)=>visible(column[2])===labels[i]))
 for(const [i,key] of ['bidno','opendate'].entries()){
  const column=columns[i===0?0:3]
  check(column.index<=sorts[i].index&&sorts[i].index<column.index+column[0].length)
  check(destination(sorts[i][0])==='/osp/lapac/dspBid.cfm?search=department&amp;term='+o.term+'&amp;order=ascending&amp;sort='+key)
 }
 const data=body.slice(header.length)
 const rows=[...data.matchAll(/<tr class="(odd|even)Row">(.*?)<\/tr>/g)]
 check(rows.length>0&&rows.length<=750&&rows.map(r=>r[0]).join('')===data&&
  !obscured.test(data))
 const seen=new Set(),active=[],docs=new Set()
 let previous='9999-12-31',entry,lastIssued
 for(const [,band,row] of rows){
  const cells=[...row.matchAll(/<td( rowspan="\d+"| class="txt")?>(.*?)<\/td>/g)]
  check(cells.map(c=>c[0]).join('')===row)
  const start=!entry?.left
  check(cells.length===(start?5:2))
  const v=cells.map(c=>c[2].trim())
  const text=v[start?1:0],issued=date(v[start?2:1])
  check(issued<=today)
  if(start){
   const raw=v[0].replace(/<[^>]*>/g,'').trim()
   const id=raw.replace('&#x23;','#')
   check(o.code.test(id)&&id.length<=45&&!seen.has(id.toUpperCase()))
   if(o.fips){
    const encoded=id.replaceAll('-','%2D').replace('#','%23')
    check((v[4].match(/<a\s/gi)||[]).length===1&&(v[4].match(/dspBidContact\.cfm\?/gi)||[]).length===1&&
     v[4].endsWith('>'+id.split('-')[0]+'</a>')&&
     v[4].includes("/osp/lapac/dspBidContact.cfm?bidno="+encoded+"'"))
   }
   seen.add(id.toUpperCase())
   const span=cells[0][1]
   check(span===cells[3][1]&&span===cells[4][1]&&(!span||/^ rowspan="[1-9]\d?"$/.test(span)))
   const opening=v[3].match(/^(\d\d\/\d\d\/20\d\d)\s*<br \/>\s*((?:[1-9]|1[012]):[0-5]\d):00 ([AP]M CT)$/)
   check(opening)
   const day=date(opening[1])
   check(day>=issued&&day<=previous)
   previous=day
   entry={id,raw,band,issued,day,opening:day+' '+opening[2]+' '+opening[3],evidence:[],name:description(text,o),left:span?Number(span.split('"')[1])-1:0,n:0,held:false}
  }else{
   check(entry.band===band&&issued>=lastIssued)
   entry.left--
   entry.n++
  }
  lastIssued=issued
  const marker=start?'Original':'Addendum '+entry.n
  const anchors=[...text.matchAll(/(<a [^>]*>)([^<>]*)<\/a>/gi)]
   .map(([,tag,label])=>[destination(tag),label])
  const labelAt=text.indexOf('<strong>'+marker+':</strong>')
  check((text.match(/<strong>(?:Original|Addendum \d+):<\/strong>/gi)||[]).length===1)
  check(anchors.length&&anchors.length===(text.match(/<a /gi)||[]).length&&
   labelAt>=0&&text.search(/<a /i)>labelAt&&
   anchors[0][1].trim()===entry.raw+(start?'':'-'+entry.n)&&(!start||anchors[0][0].endsWith('.pdf')))
  for(const [link] of anchors){
   check(/^\/osp\/lapac\/agency\/pdf\/\d{7}(?:-\d\d)?\.(?:pdf|docx|xlsx)$/.test(link)&&!docs.has(link))
   docs.add(link)
  }
  // The same addendum number can acquire new wording or files.
  // Exclude Help, contact cells and markup. Keep this only in memory.
  if(summaries)entry.evidence.push([issued,visible(text.slice(0,labelAt)),anchors])
  entry.held||=withdrawn(text)
  if(!entry.left&&!entry.held&&entry.day>=today){
   const rev='Opening '+entry.day+(entry.n?' · Addenda '+entry.n:'')
   summaries?.set(entry.id,JSON.stringify([entry.opening,entry.evidence]))
   active.push([entry.id,entry.name,null,url,b.name,entry.issued,rev,null,null,{opening:entry.opening}])
  }
 }
 check(!entry.left&&active.length&&seen.size===(body.match(/<strong>Original:<\/strong>/g)||[]).length)
 for(const args of active)add(...args)
}

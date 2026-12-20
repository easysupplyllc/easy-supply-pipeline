// Fixed issuer listings. Discovery only. Never fetch the linked attachments,
// infer a timezone or treat the county's disposal of property as a purchase.
const dodge='https://www.co.dodge.wi.gov/businesses/doing-business/rfp'
const scurry='https://www.co.scurry.tx.us/page/CountyBids'
function check(ok){if(!ok)throw Error('layout')}
const text=s=>s.replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&rsquo;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
const safe=(s,max=145)=>s&&s.length<=max&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|[<>]|cancel|withdraw|rescinded|postpone|closed\b/i.test(s)
function one(s,re){
 const hits=[...s.matchAll(re)]
 check(hits.length===1)
 return hits[0]
}
function date(y,m,d){
 const value=new Date(Date.UTC(+y,+m-1,+d))
 check(value.getUTCFullYear()===+y&&value.getUTCMonth()===+m-1&&value.getUTCDate()===+d)
 return value.toISOString().slice(0,10)
}
function numeric(s){
 const [,m,d,y]=one(s,/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/g)
 return date(y,m,d)
}
export function countyPosts(b,html,add){
 const seen=new Set()
 if(b.format==='dodge'){
  check(b.url===dodge&&b.key==='county55027'&&html.includes('<title>RFP - Dodge County, Wisconsin</title>'))
  const count=one(html,/fsItemCount_(\d+)"[^>]*data-board-id="17"/g)[1]
  const cards=[...html.matchAll(/<article class="fsStyleAutoclear fsBoard-17 fsCategory-(\d+)" data-post-id="(\d{1,10})"[^>]*>([\s\S]*?)<\/article>/g)]
  check(cards.length>0&&cards.length<=50&&cards.length===+count&&cards.length===(html.match(/data-post-id=/g)||[]).length)
  for(const [,category,post,body] of cards){
   const status=one(body,/<li class="fsCategory">([^<]+)<\/li>/g)[1]
   check(({2:'Closed',3:'Open',4:'Awarded',5:'Canceled'})[category]===status&&!seen.has(post))
   seen.add(post)
   if(status!=='Open')continue
   const [,slug,link,label]=one(body,/<a class="fsPostLink" data-slug="(rfp\/post\/[a-z0-9-]{1,160})"[^>]* href="([^"]+)">([^<]+)<\/a>/g)
   check(link==='https://www.co.dodge.wi.gov/p-clone/~board/'+slug&&safe(text(label)))
   const summary=text(one(body,/<div class="fsSummary">([\s\S]*?)<\/div>/g)[1].replace(/<br\s*\/?>/g,' '))
   const [,id,start,end,time]=one(summary,/\bRF[BPQ] Number: (#?[A-Za-z0-9 -]{1,44}) Start Date: ([\d/]+) Close Date: ([\d/]+) ((?:0?[1-9]|1[0-2]):[0-5]\d [ap]m)$/gi)
   const posted=numeric(start),due=numeric(end)
   check(posted<=due&&safe(id)&&!seen.has('id:'+id))
   seen.add('id:'+id)
   add(id,label,due,link,null,posted,'Post '+post+' · '+time,time)
  }
  return
 }
 check(b.url===scurry&&b.key==='county48415'&&html.includes('<title>County Bids | Scurry County, Texas</title>'))
 const body=one(html,/<span class="Pagename">County Bids<\/span>[^]*?<div class="eztext_area">([^]*?)<\/div>/g)[1]
 const row=/<li>([\s\S]*?)<\/li>/g
 const entries=[...body.matchAll(row)]
 check(entries.length>0&&entries.length<=80&&!text(body.replace(row,''))&&entries.length===(html.match(/NOTICE TO BIDDERS OF SCURRY/gi)||[]).length)
 for(const [,entry] of entries){
  const [,file,label,rest]=one(entry,/^\s*(?:<p[^>]*>)?<a href="\/upload\/page\/0083\/([a-z0-9 -]{1,98})\.(?:docx?|pdf)">([^<]+)<\/a>([^]*)$/gi)
  check(safe(file)&&!seen.has(file)&&!/<a\b/i.test(rest))
  seen.add(file)
  const [,action,title]=one(text(label),/^NOTICE TO BIDDERS OF SCURRY COUNTY'S INTENTION TO RECEIVE BID PROPOSALS (FOR THE SALE OF|TO CONSIDER PURCHASE OF|TO CONSIDER FOR) ([A-Z0-9 &-]+)\.?$/g)
  const [,weekday,month,d,y,time,ampm]=one(text(rest),/^\.?\s*Scurry County Commissioners' Court will receive bids until ([A-Z]+), ([A-Z]+) (\d{1,2}), (20\d\d),? at ((?:0?[1-9]|1[012]):[0-5]\d) ([AP])\.M\.$/g)
  const m='JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER'.split(' ').indexOf(month)+1
  const due=date(y,m,d),close=time+' '+ampm+'M'
  check('SUNDAY MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY'.split(' ')[new Date(due).getUTCDay()]===weekday&&safe(title))
  if(action==='FOR THE SALE OF')continue
  add('Scurry '+file,title,due,b.url,null,null,close,close)
 }
}

// The public Current tab also contains expired rows. Use the county's
// calendar day. Never persist portal session links, hidden fields or forms.
export function salem(b,html,add,today){
 check(b.key==='county34033'&&b.url==='https://salempurchasing.org/bids/search?rfp_filter_status=current'&&
  /^20\d\d-\d\d-\d\d$/.test(today)&&html.includes('<title>Purchasing Portal</title>')&&
  html.includes('<h3>Search Results</h3>')&&html.includes('class="base_url" value="https://salempurchasing.org/"'))
 const [,head,body]=one(html,/<table id="example"[^>]*>\s*<thead>([^]*?)<\/thead>\s*<tbody>([^]*?)<\/tbody>\s*<\/table>/g)
 check(text(head.replace(/<\/th>/g,' '))==='# Status Title Posted Date Due Commodity')
 const row=/<tr class="pointer">([^]*?)<\/tr>/g
 const entries=[...body.matchAll(row)],seen=new Set()
 check(entries.length>0&&entries.length<=200&&!body.replace(row,'').trim())
 for(const [,entry] of entries){
  const cell=/<td(?: nowrap)?>([^]*?)<\/td>/g
  const values=[...entry.matchAll(cell)].map(m=>m[1].trim())
  check(values.length===6&&!entry.replace(cell,'').trim()&&values[1]==='Current')
  const [,post,id]=one(values[0],/^<a href="\/bids\/view\?rfp_session=(\d{14})">(\d\d-\d{1,4}(?: Resubmission)?)<\/a>$/g)
  check(!seen.has(post)&&!seen.has(id))
  seen.add(post)
  seen.add(id)
  const posted=numeric(values[3]),due=numeric(values[4])
  check(posted<=due)
  if(due<today)continue
  check(!/[<>]/.test(values[2])&&safe(text(values[2]),500)&&values[2].length<=500)
  add(id,values[2],due,b.url,null,posted)
 }
}

// Berkeley posts each contract followed by a description and optional
// dated file notices. Keep the public detail link and issue times only.
export function berkeley(b,html,add){
 check(b.key==='county45015'&&b.url==='https://proposals.berkeleycountysc.gov/solicitations.php'&&
  html.includes('<title>Berkeley County Government Online Bids and Solicitations System</title>')&&
  html.includes('<a class="active" href="solicitations.php">SOLICITATIONS</a>')&&
  html.includes('Only current solicitations are shown here.'))
 const [,body]=one(html,/<table class="gridtablefixed">([^]*?)<\/table>/g)
 const tr=/<tr>([^]*?)<\/tr>/g
 const rows=[...body.matchAll(tr)].map(m=>m[1].trim())
 check(!body.replace(tr,'').trim()&&rows.length<=500&&
  rows.shift()==='<th>Contract #</th><th>Type</th><th>Title</th><th>Expires On</th><th>Posted On</th>')
 const ids=new Set(),links=new Set()
 function stamp(s){
  const [,y,m,d,h,min,part]=one(s,/^(20\d\d)-(\d\d)-(\d\d) (1[012]|0?[1-9]):([0-5]\d)([AP]M)$/g)
  return {day:date(y,m,d),close:h+':'+min+' '+part,sort:date(y,m,d)+'T'+String(+h%12+(part==='PM'?12:0)).padStart(2,'0')+':'+min}
 }
 while(rows.length){
  const [,path,id,kind,label,end,start]=one(rows.shift(),/^<td><a href='(proposals_detail\.php\?id=[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12})'>([0-9A-Z/-]{3,48})<\/a><\/td><td>(Invitation for Bids|Request for Proposals|Request for Qualifications)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td>$/g)
  check(!ids.has(id)&&!links.has(path)&&safe(text(label)))
  ids.add(id)
  links.add(path)
  const due=stamp(end),posted=stamp(start)
  check(posted.sort<=due.sort&&rows.length)
  const [,summary]=one(rows.shift(),/^<td colspan=5>((?:[^<]|<br>)+)<\/td>$/g)
  check(safe(text(summary),6000)&&!/(?:sale of surplus|surplus auction)/i.test(summary))
  const updates=[]
  while(rows[0]?.startsWith('<td colspan=5>')){
   const [,when,files]=one(rows.shift(),/^<td colspan=5><strong>Added ([^<]+):<\/strong>((?:<br>[^<]+)+)<\/td>$/g)
   const changed=stamp(when)
   check(safe(text(files),1000)&&changed.sort>=posted.sort&&updates.length<24)
   updates.push([changed.sort,files.split('<br>').length-1])
  }
  add(id,label,due.day,path,null,posted.day,JSON.stringify([kind,start,end,updates]),due.close)
 }
 check(ids.size>0&&ids.size===(html.match(/proposals_detail\.php\?id=/g)||[]).length)
}

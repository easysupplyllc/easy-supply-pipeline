import {easternCutoff} from '../public/cutoff.js'

// Page one of the city register, not the statewide supplier portal.
// Attachments are change evidence only. Never request or expose their URLs.
const origin='https://eastprovidenceri.gov',url=origin+'/rfp',buyer='City of East Providence'
const check=ok=>{if(!ok)throw Error('layout')}
const code=/^EP(\d\d)\/(\d\d)-\d{2,3}R?$/
const route=/^\/rfp\/(20\d\d)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/
function clock(stamp){
 const hour=Number(stamp.slice(11,13))
 return (hour%12||12)+stamp.slice(13,16)+(hour<12?' AM':' PM')
}
export function eastReceipt(i){
 const stamp=/^(20\d\d-\d\d-\d\dT\d\d:\d\d:00-0[45]:00) [a-f0-9]{64}$/.exec(i.rev)?.[1]
 if(stamp&&i.state==='RI'&&i.buyer===buyer&&code.test(i.id)&&i.due===stamp.slice(0,10)&&
    clock(stamp)===i.close&&i.href?.startsWith(url+'/')&&route.test(i.href.slice(origin.length)))
  return easternCutoff(stamp)
}
export function eastProvidence(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='epri'&&b.state==='RI'&&b.name===buyer&&b.url===url&&b.limited===true&&!b.site&&!b.fips)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<title>Solicitations | City of East Providence, RI</title>')&&
  page.includes('<form action="/rfp" method="get" id="views-exposed-form-rfps-panel-pane-all-rfp"')&&
  page.includes('<li class="pager-current">Page 1</li>')&&page.split(/<table\b/i).length===2)
 const parts=page.split('<table class="table table-striped table-bordered table-hover" > ')
 check(parts.length===2)
 const body=parts[1].split(' <tbody> ')
 check(body.length===2&&clean(body[0])==='A listing of current RFPs available for bidding Title - Solicitation # Documents Closing Date Post Date Bid Tabulation Awardee')
 const table=body[1].split(' </tbody> </table>')
 check(table.length===2)
 const rows=table[0].split('</tr>')
 check(rows.pop()===''&&rows.length===20&&page.split('field-name-field-solicitation-no').length===21)
 const ids=new Set(),links=new Set(),today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 for(const row of rows){
  const cells=row.trim().split('</td>')
  check(cells.pop()===''&&cells.length===6&&row.split(/<td\b/i).length===7&&row.split(/<tr\b/i).length===2)
  const name=/^<tr class=""> <td class="views-field views-field-title" > <a href="([^"<>]+)">([^<>]+)<\/a> - <div class="field field-name-field-solicitation-no field-type-text field-label-hidden"> <div class="field-items"> <div class="field-item even">([^<>]+)<\/div> <\/div> <\/div> $/.exec(cells[0])
  check(name)
  const [,path,text,id]=name,ref=code.exec(id),link=route.exec(path)
  check(ref&&(+ref[1]+1)%100===+ref[2]&&link&&path.length<210&&!ids.has(id)&&!links.has(path))
  ids.add(id);links.add(path)
  const date=/^ <td class="" > <span class="date-display-single" property="dc:date" datatype="xsd:dateTime" content="(20\d\d-\d\d-\d\dT\d\d:\d\d:00-0[45]:00)">([A-Z][a-z]{2}), (\d\d\/\d\d\/20\d\d) - (\d\d?:\d\d[ap]m)<\/span> $/.exec(cells[2])
  const written=/^ <td class="views-field views-field-created" > (\d\d\/\d\d\/20\d\d) $/.exec(cells[3])
  check(date&&written)
  const [,stamp,week,printed,time]=date,due=day(printed),end=easternCutoff(stamp),posted=day(written[1])
  check(end&&due===stamp.slice(0,10)&&time===clock(stamp).toLowerCase().replace(' ','')&&
   week===new Date(due).toUTCString().slice(0,3)&&posted&&posted.startsWith(link[1])&&posted<=today&&posted<=due&&
   Date.parse(due)-Date.parse(today)<=366*86400000)
  if(end<=Date.parse(at))continue
  const title=clean(text)
  check(publishable(title)&&/^[A-Za-z0-9][A-Za-z0-9 .,'’&()#:/-]{2,144}$/.test(title)&&
   !/cancel|withdraw|\bclosed\b|award|postpon|suspend|rescind|draft|sole source|request for information|\bRFI\b|&[#\w]+;/i.test(title+' '+path+' '+clean(cells[1]))&&
   cells[4]===' <td class="" > '&&cells[5]===' <td class="" > ')
  const slug=title.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/-$/,'')
  check([slug,slug.replace(/-(?:for|of|the|at|to)(?=-)/g,'')].includes(link[2]))
  const docs=cells[1]
  check(docs.startsWith(' <td class="" > <ul class="field field-name-field-file-document field-type-file field-label-hidden"> ')&&
   docs.endsWith(' </ul> ')&&!/\b(?:style|hidden)=|<\/?(?:tr|td|table)\b/i.test(docs.slice(5)))
  const files=[...docs.matchAll(/<a href="https:\/\/eastprovidenceri\.gov\/sites\/default\/files\/field\/files-docs\/rfp\/([a-zA-Z0-9_.-]+\.pdf)" type="application\/pdf; length=([1-9]\d{1,9})" title="\1">([^<>]+)<\/a>/g)]
  check(files.length&&files.length<=30&&files.length===docs.split(/<a\b/i).length-1&&
   new Set(files.map(f=>f[1])).size===files.length&&files.some(f=>f[1].toUpperCase().includes(id.replace('/',''))))
  summaries?.set(id,JSON.stringify(files.map(f=>f.slice(1)).sort((a,b)=>a[0].localeCompare(b[0]))))
  add(id,title,due,path,buyer,posted,stamp,clock(stamp),b.state)
 }
}

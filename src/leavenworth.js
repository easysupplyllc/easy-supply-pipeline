// Only the county's dated Bid Notices grid. Standalone links above the
// grid have no closing date or status. Never follow or publish file URLs.
export const bidNotices='https://files.leavenworthcounty.gov/information/bid_opportunities/index.php'
export function leavenworthCode(b){
 if(b.key==='county20103'&&b.fips==='20103'&&b.format==='leavenworth'&&b.state==='KS'&&
    b.name==='Leavenworth County, KS'&&b.limited===true&&!b.site&&b.url===bidNotices)return b.fips
}
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function stamp(text,day){
 const m=/^([A-Z][a-z]+) (\d{1,2}), (20\d\d) (:|(?:0?[1-9]|1[012]):[0-5]\d [AP]M)$/.exec(text.trim())
 check(m)
 const date=day((months.indexOf(m[1])+1)+'/'+m[2]+'/'+m[3])
 check(date)
 return [date,m[4]===':'?'':m[4]]
}
const header='<table width="100%" style="font-size:14px;" class="rpfbids"><tbody><tr bgcolor="#000" id="rz-rpfbids-row">'+
 ['Description','Opening Date/Time','Closing Date/Time'].map((title,i)=>
  '<td width="'+(i?'25':'50')+'%"><font color="#ffffff">&nbsp;<b>'+title+'</b></font></td>').join('')+
 '</tr><tr><td colspan="3">'
const start='<table border="0" width="100%"><tbody><tr><td width="50%">'
const end='</td></tr><tr><td colspan="3"><hr width="100%" color="000066"></td></tr></tbody></table>'
export function leavenworth(b,html,add,at,day,clean,publishable,summaries){
 check(leavenworthCode(b)&&Number.isFinite(Date.parse(at)))
 const raw=html.replace(/<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
 const parts=raw.split('<!--Bids Posting Starts-->')
 const section=parts[1]?.split('<!--Bids Posting Ends-->')
 check(parts.length===2&&section?.length===2&&raw.match(/<base\b/gi)?.length===1&&
  parts[0].includes('<base href="https://files.leavenworthcounty.gov/" />')&&
  parts[0].includes('<title>Welcome to Leavenworth County, KS</title>')&&
  parts[0].includes('<h2 id="flyout-header">Bid Notices</h2>')&&section[1].includes('Leavenworth, KS 66048')&&
  !/rfpbid_rz|class="rpfbids"/i.test(parts[0]+section[1])&&!/<template\b/i.test(raw))
 const table=section[0].replaceAll('<!-- REVIZE DISPLAY UPLOAD FILE -->','')
  .replace(/>\s+</g,'><').replace(/\s+/g,' ').replace(/" >/g,'">').trim()
 const footer='</td></tr></tbody></table></div>'
 check(table.startsWith('<div>'+header)&&table.endsWith(footer))
 const records=table.slice(5+header.length,-footer.length).split(start)
 check(records.shift()===''&&records.length>0&&records.length<=100)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const seen=new Map(),files=new Set(),subjects=new Set()
 let live=0
 for(const record of records){
  check(record.endsWith(end))
  const cells=record.slice(0,-end.length).split('</td><td width="25%" align="center">')
  const link=/^<a name="rfpbid_rz([1-9]\d{0,8})"><\/a><a href="([^"<>]{1,200})">([^<>]{1,240})<\/a><br>$/.exec(cells[0])
  check(cells.length===3&&link)
  const [,number,route,title]=link,id='KS20103-'+number,label=clean(title)
  check((route==='bid_detail_T35_R'+number+'.php'||/^Bid Notices\/[A-Za-z0-9(). _-]+\.pdf\?t=20\d{13}$/.test(route))&&
   !route.includes('..')&&label.length<=145&&publishable(label)&&
   !/cancel|withdraw|postpon|addend|amend|reject|rescind|retract|supersed|closed|award|sole source|\bRFI\b|results|�/i.test(label+' '+route))
  // Opening is the beginning of the posting window, not the deadline.
  const [from]=stamp(cells[1],day),[due,clock]=stamp(cells[2],day)
  check(from<=due&&Date.parse(due)-Date.parse(today)<=366*86400000)
  const signature=JSON.stringify([route,label,cells[1].trim(),cells[2].trim()])
  if(seen.has(id)){check(seen.get(id)===signature);continue}
  const file=route.split('?')[0].toLowerCase(),subject=JSON.stringify([label.toLowerCase(),due])
  check(!files.has(file)&&!subjects.has(subject))
  seen.set(id,signature)
  files.add(file)
  subjects.add(subject)
  if(from>today||due<today)continue
  summaries?.set(id,signature)
  add(id,label,due,b.url,b.name,null,due+' '+clock,clock?'Due '+clock:'','KS')
  live++
 }
 check(live)
}

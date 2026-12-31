// New Orleans advertises receipt times in its own active-bid table.
// Parse the numeric detail route as data only. Never execute onclick,
// visit forms, download attachments or infer the time zone of a cutoff.
const check=ok=>{if(!ok)throw Error('layout')}
const header='<div class="table-responsive"><table class="table table-striped"><thead class="bg-gray2"><tr>'+
 '<th>Bid/Proposal</th><th>Contract Number</th><th>Latest Addendum</th><th>Available</th><th>Response Due</th></tr></thead><tbody>'
const rowStart='<tr class="clickable-row" style="cursor: pointer;" onclick="window.location.href=\'/Bids/Details/'
const date=/^\d\d?\/\d\d?\/20\d\d$/
const stamp=/^(\d\d?\/\d\d?\/20\d\d) ((?:0?[1-9]|1[012]):[0-5]\d [AP]M)$/
const muted='<small class="text-muted">'
function text(cell){
 check(cell.startsWith(muted)&&cell.endsWith('</small>'))
 return cell.slice(muted.length,-8)
}
export function waterBoard(b,html,add,at,day,clean,publishable){
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 check(b.key==='swbno'&&b.name==='Sewerage & Water Board of New Orleans'&&b.state==='LA'&&b.limited===true&&
  b.url==='https://swbno.org/Bids'&&page.endsWith('</html>')&&page.split('<title>').length===2&&
  page.includes('<title>Bid Advertisements &amp; Specifications - Sewerage &amp; Water Board of New Orleans</title>')&&
  page.includes('<h1 class="page-title" data-testid="">Bid Advertisements &amp; Specifications</h1>')&&
  !/<(?:base|template)\b|class="pagination|aria-hidden="true" id="bids-container"/i.test(page))
 const list=page.split('<div id="bids-container">')
 check(list.length===2)
 const count=/<p class="text-muted"> ([1-9]\d?) active bids? found <\/p><\/div><\/div><\/div>$/.exec(list[0])
 check(count&&page.split(' active bid').length===2&&page.split('/Bids/Details/').length===+count[1]+1)
 const [body,...after]=list[1].split('</div></div></section></main>')
 check(after.length===1)
 const groups=body.split('<div class="bid-type-section mb-4"><h3 class="text-colored mb-3">')
 check(groups.shift()===''&&groups.length&&groups.length===page.split('<table').length-1)
 const seen=new Set(),contracts=new Set(),categories=new Set(),out=[]
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 for(const group of groups){
  const [category,rows,...extra]=group.split('</h3>'+header)
  const tail='</tbody></table></div></div>'
  check(!extra.length&&rows?.endsWith(tail)&&/^[A-Za-z ]{3,70}$/.test(category)&&!categories.has(category))
  categories.add(category)
  const parts=rows.slice(0,-tail.length).split(rowStart)
  check(parts.shift()===''&&parts.length>0)
  for(const part of parts){
   const route=/^([1-9]\d{0,8})'"><td>/.exec(part)
   check(route&&!seen.has(route[1])&&part.endsWith('</td></tr>'))
   seen.add(route[1])
   const cells=part.slice(route[0].length,-10).split('</td><td>')
   check(cells.length===5)
   const [title,id,addendum,available,deadline]=cells
   check(/^20\d\d-SWB-\d{1,5}(?: \(\d{1,8}\))?$/.test(id)&&!contracts.has(id))
   contracts.add(id)
   const start='<strong>'+id+' ',end='</strong><br>'+muted+'(Contract '+id+')</small>'
   check(title.startsWith(start)&&title.endsWith(end))
   const raw=title.slice(start.length,-end.length)
   check(!/[<>]|&(?!amp;|#39;|#8217;)/i.test(raw))
   const label=clean(raw)
   check(publishable(label)&&label.length>=3&&label.length<=120&&
    !/cancel|withdraw|awarded|rescind|closed|postpon|retract|supersed|sole source|\bRFI\b|ignore|�/i.test(label))
   const issue=text(available),clock=stamp.exec(text(deadline)),amend=text(addendum)
   const posted=day(issue),due=clock&&day(clock[1])
   check(date.test(issue)&&posted&&posted<=today&&due&&due>=posted&&Date.parse(due)-Date.parse(posted)<=366*86400000)
   check(amend==='-'||date.test(amend)&&day(amend)&&day(amend)>=posted&&day(amend)<=today)
   if(due>=today)out.push([id,label,due,'/Bids/Details/'+route[1],b.name,posted,
    category+' '+clock[2]+' '+(amend==='-'?'-':'Addendum '+day(amend)),clock[2],b.state])
  }
 }
 check(seen.size===Number(count[1])&&out.length)
 for(const args of out)add(...args)
}

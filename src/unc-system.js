// UNC's capital project board mixes six solicitation stages with
// approved contracts and meeting notices. Only use the public listing.
// The numeric ID identifies a posting, not a contract or a bid number.
const sections=[
 ['des_solicit','Designer Solicitations','Closing','Design'],
 ['db_risk','Design-Build Solicitations','Closing','Design-build'],
 ['app_contract','Approved Design Contracts'],
 ['bid_solicit','Construction Bids','Bid Date','Construction'],
 ['pre_solicit','Construction Solicitations to Prequalify Contractors','Due Date','Prequalification'],
 ['bidpre_solicit','Construction Bid Solicitations from Prequalified Contractors','Bid Date','Prequalified only'],
 ['cm_risk','Construction Manager-at-Risk Solicitations','Closing','CM at risk'],
 ['pub_meeting','Public Meeting Notices under GS 133-3']
]
const path='/apps/finance/vendors/opportunities.htm'
const check=ok=>{if(!ok)throw Error('layout')}
export function uncSystem(page,day,clean,today){
 const parts=page.split('<div class="accordion_header">')
 check(parts.length===sections.length+1&&parts.shift().includes('<h1> Opportunities to Do Business with the Universities</h1>'))
 const tail=parts.at(-1).split("<div class='accordion_footer'")
 check(tail.length===2)
 parts[parts.length-1]=tail[0]
 const rows=[]
 for(const [i,section] of parts.entries()){
  const [code,name,heading,stage]=sections[i]
  const head=section.split('<h4>')
  check(head.length===2&&!/<(?:table|tr|td)\b/i.test(head[0]))
  const [header,...body]=head[1].split('</h4></div><div class="accordion_results" style="display:none;" id="finads_'+code+'"><div class="toolbar_header"></div>')
  const marker="<a href='"+path+"?mode=results&code="+code+"' onclick='finads_toggle_actions(this,\"finads_"+code+"\"); return false;'>"+name+"</a>"
  check(body.length===1&&header.startsWith(marker)&&/^ \((0|[1-9]\d{0,2})\) $/.test(header.slice(marker.length)))
  if(!stage)continue
  const n=Number(header.slice(marker.length+2,-2))
  if(!n){
   check(body[0]===' Currently, no results. </div>')
   continue
  }
  const start='<table id="finads_archive_table_'+code+'" class="reponsive-table"><thead><tr>'
  const end='</tbody></table></div>'
  check(n<=200&&body[0].startsWith(start)&&body[0].endsWith(end))
  const [titles,...content]=body[0].slice(start.length,-end.length).split('</tr></thead><tbody>')
  const cols=titles.split('</th>')
  check(content.length===1&&cols.pop()===''&&cols.length===4)
  for(const [j,title] of ['University','Project','Initial Posting',heading].entries()){
   const col=cols[j].replace(' <span class="finads-sort-indicator" aria-hidden="true">&#9652;&#9662;</span>','')
   check(/^<th scope="col" aria-sort="none"(?: align='center')?><button type="button" class="finads-sort-header">[^<>]+<\/button>$/.test(col)&&clean(col)===title)
  }
  const lines=content[0].split('</tr>')
  check(lines.pop()===''&&lines.length===n)
  for(const line of lines){
   const fields=line.split('</td>')
   check(fields.pop()===''&&fields.length===4)
   const campus=/^<tr><td headers="University">([A-Za-z][A-Za-z &.'-]{2,75})$/.exec(fields[0])
   const project=/^<td headers="Project"><a href='\/apps\/finance\/vendors\/opportunities\.htm\?mode=view&code=([a-z_]+)&id=([1-9]\d{5,7})' onClick="activateLightBox\(this\.href,true\); return false;">([^<>]+)<\/a>$/.exec(fields[1])
   check(campus&&project&&project[1]===code)
   const date=(field,key)=>{
    const prefix='<td headers="'+key+'" align=\'center\'>'
    const value=field.slice(prefix.length)
    check(field.startsWith(prefix)&&/^\d\d\/\d\d\/\d\d$/.test(value)&&day(value))
    return day(value)
   }
   // The prequalified table labels its last column Bid Date and the
   // cells Due Date. Both refer to Bid Date in the linked posting.
   const posted=date(fields[2],'Initial Posting')
   const due=date(fields[3],code==='bidpre_solicit'?'Due Date':heading)
   check(posted<=today&&posted<=due&&Date.parse(due)-Date.parse(posted)<=366*86400000)
   const title=clean(project[3]),buyer=clean(campus[1])
   check(/^[A-Za-z0-9][A-Za-z0-9 .,:;()#&’–/'-]*$/.test(title)&&!/&[#\w]+;|closed|suspend|reject|results?\b|\d+\/\d+\/\d+/i.test(title)&&
    !/&[#\w]+;|ignore |instructions|prompt/i.test(buyer))
   rows.push({id:'UNC-'+project[2],label:stage+' · '+title,buyer,due,posted,time:'',
    href:'https://www.northcarolina.edu'+path+'?mode=view&code='+code+'&id='+project[2],
    files:[code,project[2],buyer,title,posted,due]})
  }
 }
 return rows
}

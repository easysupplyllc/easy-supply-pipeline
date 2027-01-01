// One public SDDOT sample. Read the earliest future advertisement and
// its project table. Never follow links to plans, files or sign-in.
// A letting date is not a verified receipt deadline.
const url='https://apps.sd.gov/HC65BidLetting/ebslettings1.aspx'
const buyer='South Dakota Department of Transportation'
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function date(text){
 const m=/^([A-Z][a-z]+) (\d{1,2}), (20\d\d)$/.exec(text)
 check(m)
 const iso=m[3]+'-'+String(months.indexOf(m[1])+1).padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
 return iso
}
function page(html,path,title){
 const p=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(p.endsWith('</html>')&&!/<(?:base|template)\b/i.test(p)&&
  p.includes('<title> South Dakota Department of Transportation - </title>')&&
  p.split(/<form\b/i).length===2&&p.includes('<form name="aspnetForm" method="post" action="./'+path+'" id="aspnetForm" autocomplete="off">')&&
  p.includes('<span id="cpSubContent_MainTitle1_MainTitle">'+title+'</span>'))
 return p
}
export function advertised(b,html,at){
 check(b.key==='sddot'&&b.format==='sdLettings'&&b.state==='SD'&&b.name===buyer&&
  b.limited===true&&b.url===url&&!b.site&&!b.fips)
 const p=page(html,'ebslettings1.aspx','SDEBS Lettings')
 const parts=p.split('>Lettings Currently Advertised for Bids:</span>')
 check(parts.length===2&&parts[0].includes('>Anticipated Bidding Schedule:'))
 const section=parts[1].split('<span id="ctl00_cpSubContent_Label3"')
 check(section.length===2&&section[1].includes('>Status of Lettings Post Bid Opening:</span>'))
 const rows=section[0].replace(/(?: <br \/>)+ $/,'').trim().split('</li>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=20&&p.split('id="ctl00_cpSubContent_repCurLettings_').length===rows.length+1)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const dates=new Set(),paths=new Set()
 let first
 for(const [i,row] of rows.entries()){
  const m=/^<li style="text-align: left;"> <a id="ctl00_cpSubContent_repCurLettings_ctl(\d\d)_LettingId" href="(ebslettingsdetail1\.aspx\?args=[A-F0-9]{48})"><font color="#872E2E">([^<>]+)<\/font><\/a>$/.exec(row.trim())
  check(m&&+m[1]===i&&!paths.has(m[2])&&!section[1].includes('href="'+m[2]+'"'))
  const opening=date(m[3])
  check(!dates.has(opening)&&Date.parse(opening)-Date.parse(today)<=180*86400000)
  paths.add(m[2]);dates.add(opening)
  if(opening>today&&(!first||opening<first.opening))first={opening,path:m[2],href:new URL(m[2],url).href}
 }
 // An empty, elapsed or unrecognized list cannot renew prior projects.
 check(first)
 return first
}

export function sdLettings(b,pair,add,at,clean,publishable){
 const {opening,path}=advertised(b,pair.index,at)
 const p=page(pair.detail,path,'Letting Detail')
 const stamp=opening.slice(5,7)+opening.slice(8)+opening.slice(2,4)
 const m=/<span id="ctl00_cpSubContent_lblLettingDate" style="display:inline-block; margin-left:12px; font-size:16px;"><font color="Black">([^<>]+)<\/font><\/span>/.exec(p)
 check(m&&date(m[1])===opening&&p.split('id="ctl00_cpSubContent_lblLettingDate"').length===2&&
  p.includes('id="ctl00_cpSubContent_noticetocontractors" href="https://apps.sd.gov/HC65C2C/EBS/lettings/'+stamp+'Notice.pdf"')&&
  p.includes('>Advertisement of Highway Bid Letting</font>'))
 const tables=p.split('<table id="ctl00_cpSubContent_itemtable" rules="all" border="1" width="728">')
 check(tables.length===2)
 const [body,footer]=tables[1].split('</table>')
 check(footer?.includes('* Indicates Combo Bids')&&footer.includes('Indicates Optional Combination Bids')&&
  !/\b(?:hidden|withdraw\w*|cancel\w*|closed|awarded|postpon\w*|suspended|draft|RFI|deleted|removed)\b|display:\s*none/i.test(body))
 const rows=body.trim().split('</tr>')
 check(rows.pop()===''&&clean(rows.shift())==='Projects Available for Bidding'&&
  clean(rows.shift())==='Item # Contract Information Plans'&&rows.length>0&&rows.length<=80&&
  p.split(' - PCN - ').length===rows.length+1)
 const ids=new Set()
 for(const [i,row] of rows.entries()){
  const r=/^<tr align="left" valign="top" bgcolor="#C4C4C4"> <td valign="top" width="5%"><span>(\*|&lt;&gt;)? (\d{1,3})<\/span><\/td><td valign="top" width="55%"><span>([^<>]+) - PCN - ([A-Z0-9]{4})<br \/><\/span><span>([A-Za-z .'-]+) Area<br \/><\/span><span>(\d{1,2}) - addendums for this contract<br \/><\/span><span>(\d{1,3}) - questions for this contract<br \/><\/span>/.exec(row.trim())
  check(r&&+r[2]===i+1&&!ids.has(r[4])&&row.split(/<td\b/i).length===4&&row.trim().endsWith('</td>')&&
   row.split('_SpecProv.pdf"').length===2&&row.includes('href="https://apps.sd.gov/HC65C2C/EBS/lettings/specprov/'+r[4]+'_SpecProv.pdf"')&&
   row.includes('>View Addenda<br />')&&row.includes('>Project Q&A<br />'))
  ids.add(r[4])
  const label=clean(r[3]).replace(/,$/,'')+' ('+r[5]+')'
  check(publishable(label)&&/^[A-Za-z0-9][A-Za-z0-9 .,'&()#:/+-]{2,108}$/.test(label)&&
   label.includes(' - ')&&!/&[#\w]+;/.test(label))
  const flags=(r[1]?'Combo · ':'')+(+r[6]?'Addenda · ':'')
  const rev=[opening,r[1]||'',r[2],r[6],r[7]].join('|')
  add('PCN-'+r[4],label,null,url,buyer,null,rev,'','SD',{opening,flags})
 }
}

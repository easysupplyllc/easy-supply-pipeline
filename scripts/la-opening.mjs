// Offline research. node scripts/la-opening.mjs DIRECTORY.json AS_OF_UTC CAPTURED_UTC URL DETAIL.html
// The URL is provenance supplied with a local capture. Do not load any page, form or link.
// An opening can precede syndication. Compare only calendar days and keep both dates.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {officeLeads} from './office-leads.mjs'

const stamp=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
function day(value,clock=false){
 const m=/^(\d{1,2})\/(\d{1,2})\/(20\d\d)( (?:0?[1-9]|1[012]):[0-5]\d:[0-5]\d [AP]M)?$/.exec(value)
 if(!m||!!m[4]!==clock)return
 const d=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
 if(stamp(d+'T00:00:00.000Z'))return d
}
function details(html,code){
 if(typeof html!=='string'||html.length>250000||!html.trimEnd().endsWith('</html>'))return
 const page=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi,'').replace(/\s+/g,' ')
 if(!page.includes('<title> Do Business With Public Works - Project Details </title>')||
    (page.match(/<title\b/gi)||[]).length!==1||(page.match(/<form\b/gi)||[]).length!==1||
    (page.match(/<\/form>/gi)||[]).length!==1||(page.match(/main_pnlDetails/gi)||[]).length!==1)return
 const form=page.split('<form method="post" action="./ProjectDetail.aspx?project_id='+code+'" id="form1" class="form-horizontal" role="form">')[1]?.split('</form>')[0]
 const panel=form?.split('<div id="main_pnlDetails" class="ContentDetailContainer"> <h2 role="heading" aria-level="1"><span>Purchasing Opportunity Summary</span></h2> ')[1]
 if(!panel)return
 const labels=['Bid Number','Bid Title','Bid Type','Bid Description','Department','Commodity Code','Commodity Description','Bid Open Date','Bid Closing Date']
 const values=[]
 let rest=panel
 for(const name of labels){
  const row=/^<div class="row"> <label class="col-sm-2">([^<>]+): <\/label> <div class="col-sm-10"><span>([^<>]*)<\/span><\/div> <\/div> /.exec(rest)
  if(!row||row[1]!==name)return
  values.push(row[2])
  rest=rest.slice(row[0].length)
 }
 if(!rest.startsWith('<div class="row"> <label class="col-sm-2">Contact Person: </label>')||
    (page.match(/<label\b/gi)||[]).length!==labels.length+4||
    [...rest.matchAll(/<label>([^<]+)<\/label>/g)].map(m=>m[1]).join('')!=='Name: Phone: Email: ')return
 const [id,title,,description,department,,,open,closing]=values
 if(id!==code||department!=='Internal Services Department'||!title||title!==description)return
 const opened=day(open),closed=day(closing,true)
 if(!opened||!closed||opened>closed)return
 return {title:title.replaceAll('&amp;','&'),opened,closed}
}
export function compareOpening(directory,at,{url,checked,html}){
 const status=(result,extra={})=>({reviewRequired:true,issuerVerified:false,result,...extra})
 if(!stamp(checked)||!stamp(at)||checked>at||Date.parse(at)-Date.parse(checked)>3*3600000)return status('capture-time')
 const code=typeof url==='string'&&/^https:\/\/dpw\.lacounty\.gov\/(?:C|c)ontracts\/rfb\/ProjectDetail\.aspx\?project_id=(RFB-IS-\d{8})$/.exec(url)?.[1]
 if(!code)return status('origin')
 const data=details(html,code)
 if(!data||data.opened>new Date(checked).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'}))return status('detail')
 const blocks=directory?.blocks
 if(!Array.isArray(blocks))return status('directory')
 const local=blocks.filter(b=>b?.key==='la')
 if(local.length!==1)return status('directory')
 // A limited DPW listing cannot replace regional detail reconciliation.
 const leads=officeLeads({blocks:local},at,new Map())
 if(leads.excluded.length)return status('directory')
 const ref=leads.offices.find(o=>o.fips==='06037')?.sample.find(r=>r.endsWith('/'+code))
 if(!ref)return status('unpaired')
 const row=local[0].rows.find(r=>r?.[0]===ref.split('/')[1])
 const title=row[1].slice(code.length+3).replace(/\s+/g,' ')
 if(title!==data.title)return status('subject-change',{ref})
 return status(row[3]===data.closed?'same-close-day':'close-change',{
  ref,countyOpened:data.opened,regionalPosted:row[7],countyClose:data.closed,regionalClose:row[3]})
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,at,checked,url,detail]=process.argv.slice(2)
 console.log(JSON.stringify(compareOpening(JSON.parse(readFileSync(file,'utf8')),at,{checked,url,html:readFileSync(detail,'utf8')})))
}

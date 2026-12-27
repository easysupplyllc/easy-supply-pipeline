// Offline only. node scripts/cta-clock.mjs FEED.json ISSUER.html ISSUER_URL
// Compare the CTA response field with the Chicago display implied by a
// UTC hypothesis. One agreement cannot establish platform-wide time units.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {statusAlert} from '../public/notice-key.js'
import {closeStamp,transitProjects} from '../src/bonfire.js'
const sha=b=>createHash('sha256').update(b).digest('hex')
const requireMatch=ok=>{if(!ok)throw Error('review')}
export function transitCheck(feed,issuer,url){
 const hold={reviewRequired:true,release:false,utc:null,status:'verify issuer'}
 try{
  const read=b=>{
   requireMatch(Buffer.isBuffer(b)&&b.length&&b.length<=2200000)
   return new TextDecoder('utf-8',{fatal:true}).decode(b)
  }
  const code=/^https:\/\/webapps1\.chicago\.gov\/vcsearch\/prtf\/cta\/solicitationdetails\/([A-Z0-9]{6,24})$/.exec(url)?.[1]
  requireMatch(code)
  const rows=transitProjects(JSON.parse(read(feed)))
  const page=read(issuer).replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
   .replace(/\s+/g,' ').replace(/> </g,'><')
  requireMatch(page.includes('<title>Solicitation Details</title>')&&!/<base\b/i.test(page))
  const labels=[...page.matchAll(/<label class="control-label control-label-bold">([^<>]+)<\/label>/g)].map(x=>x[1])
  const field=name=>{
   requireMatch(labels.filter(x=>x===name).length===1)
   return page.split('<label class="control-label control-label-bold">'+name+'</label></div><div class="col-xs-6 col-sm-8 col-md-9 col-lg-9">')[1].split('</div>')[0]
  }
  const value=name=>/^<label class="control-label">([^<>]+)<\/label>$/.exec(field(name))?.[1]
  const id=/^<a class="detail-link" href='https?:\/\/transitchicago\.bonfirehub\.com\/opportunities\/([1-9]\d*)' target="_blank">SOLICITATION DETAILS<\/a>$/.exec(field('Documents'))?.[1]
  requireMatch(id&&value('Agency')==='CTA'&&value('Procurement Type')==='IFB'&&value('Status')==='OPEN'&&
    (page.match(/bonfirehub\.com\/opportunities\//gi)||[]).length===1)
  const row=rows[id],title=value('Contract Name'),due=value('Response Due Date')
  requireMatch(row?.ReferenceID===code&&Object.values(rows).filter(r=>r.ReferenceID===code).length===1&&
    title===row.ProjectName&&title.startsWith(code+' - ')&&!statusAlert(title)&&!/cancel|withdraw|reopen|postpon/i.test(title)&&due?.endsWith('.0'))
  const wall=due.slice(0,-2)
  closeStamp(wall)
  const instant=closeStamp(row.DateClose)
  const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',
   day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
  // Reject both an impossible local hour and an ambiguous fallback hour.
  const matches=[5,6].map(h=>Date.parse(wall.replace(' ','T')+'-0'+h+':00')).filter(t=>fmt.format(t)===wall)
  requireMatch(matches.length===1)
  return {...hold,status:matches[0]===+instant?'consistent with UTC assumption':'conflicting close',
   issuerWall:wall,rawClose:row.DateClose,feedHash:sha(feed),issuerHash:sha(issuer)}
 }catch{return hold}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(transitCheck(readFileSync(process.argv[2]),readFileSync(process.argv[3]),process.argv[4])))

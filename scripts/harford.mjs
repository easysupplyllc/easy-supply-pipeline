// Compare public county RSS cards to the public project index offline.
// Syndicated content is not independent evidence of the issuer deadline.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {checkCountyProjects,harfordCode} from '../src/sussex.js'
import {closeStamp} from '../src/bonfire.js'
import {slots} from '../src/network.js'

const check=x=>{if(!x)throw Error('review')}
const hash=x=>createHash('sha256').update(x).digest('hex')
function read(x){
 check(Buffer.isBuffer(x)&&x.length&&x.length<=2200000)
 return new TextDecoder('utf-8',{fatal:true}).decode(x)
}
function compareTime(text,raw){
 const field=text.match(/Project closes (\w{3}) (\d{1,2}), (20\d\d) (\d{1,2}):(\d\d) (AM|PM) (EST|EDT)\.$/)
 if(!field){
  check(!/project closes/i.test(text)||text.endsWith('...'))
  return 'incomplete'
 }
 check(text.match(/project closes/gi).length===1)
 const [,m,d,y,h,min,ampm,tz]=field
 const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(m)+1
 check(month&&+h>=1&&+h<=12)
 const pad=n=>String(n).padStart(2,'0')
 const wall=y+'-'+pad(month)+'-'+pad(d)+' '+pad(h%12+(ampm==='PM'?12:0))+':'+min+':00'
 closeStamp(wall)
 const instant=new Date(wall.replace(' ','T')+(tz==='EST'?'-05:00':'-04:00'))
 check(instant.toLocaleString('sv-SE',{timeZone:'America/New_York'})===wall)
 return +instant===+closeStamp(raw)?'consistent with UTC assumption':'conflict'
}
export function harfordCheck(b,feed,issuer){
 const hold={release:false,reviewRequired:true}
 try{
  check(harfordCode(b))
  const data=JSON.parse(read(feed))
  checkCountyProjects(b,data)
  const {projects,departments}=data.payload
  const page=read(issuer).replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
   .replace(/\s+/g,' ').replace(/> </g,'><').trim()
  check(page.includes('<title>Contract Opportunities&#160; | Harford County, MD</title>')&&
   page.includes('Harford County Government has partnered with Bonfire Interactive')&&
   page.endsWith('</html>')&&!/<base\b/i.test(page))
  const parts=page.split('<h2 class="subhead1">Open Contract Opportunities</h2>')
  check(parts.length===2&&page.split('data-modulewidgettype="RSS"').length===2)
  const list=parts[1].split('data-modulewidgettype="RSS">')[1].split('<ol class="semanticList ">')[1].split('</ol>')
  check(list.length>=2&&list[1].startsWith('</div><div class="widgetFooter">'))
  const rows=list[0].split('<li class="widgetItem " >')
  check(rows.shift()===''&&rows.length&&rows.length===Object.keys(projects).length&&
   rows.length===(page.match(/bonfirehub\.com\/opportunities\//gi)||[]).length)
  const seen=new Set(),results=[]
  for(const row of rows){
   const [,id,ref,name,dept,desc]=/^<h3 class="widgetTitle"><a href="https:\/\/harfordcountymd\.bonfirehub\.com\/opportunities\/([1-9]\d*)" target=&quot;_blank&quot;>Reference #: (\d\d-\d{3})\. Name: ([^<>]+)<\/a><\/h3><p style="display:inline;" class="widgetDesc"> Department: ([^<>]+?)\. Description: ([^<>]+) <\/p><\/li>$/.exec(row)||[]
   const p=projects[id]
   check(p&&!seen.has(id)&&p.ReferenceID===ref&&p.ProjectName===name.replaceAll('&amp;','&')&&
    departments[p.DepartmentID].DepartmentName===dept.replaceAll('&amp;','&'))
   seen.add(id)
   results.push({id,clock:compareTime(desc,p.DateClose)})
  }
  return {...hold,status:'matched listings',results,sourceHash:hash(feed),referralHash:hash(issuer)}
 }catch{return {...hold,status:'verify listing'}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(harfordCheck(slots.find(harfordCode),readFileSync(process.argv[2]),readFileSync(process.argv[3]))))

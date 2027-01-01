// WEBS detail numbers identify routes. The buyer's printed reference is
// searchable evidence only and cannot join decisions or replace the ID.
// Return fixed categories only. A failed parse must never forward a
// rejected reference, date, free text or identifier to source health.
const issues=new Set(['route','calendar date','reference length','reference safety','reference has no digits',
 'reference parentheses','reference punctuation','reference entity','reference prefix','plan absent','plan value','question date','meeting clock'])
export function websIssue(value){return issues.has(value)?value:undefined}
export function websProblem(id,url,due,fields){
 if(!/^WA-\d+$/.test(id)||url!=='https://pr-webs-vendor.des.wa.gov/Search_BidDetails.aspx?ID='+id.slice(3)||
    !Array.isArray(fields)||fields.length!==4||![0,1,2,3].every(i=>typeof fields[i]==='string'))return 'route'
 const [ref,plan,questions,meeting]=fields
 const date=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
 // A project number may end in a numeric phase, e.g. 2026-026G (3-1).
 // Validate the base independently. Keep the suffix in the revision and display.
 const base=ref.replace(/ \(\d{1,2}-\d{1,2}\)$/,'')
 if(!date(due))return 'calendar date'
 if(ref.length>60)return 'reference length'
 if(/www\.|ignore|instructions|prompt|\d{3}[ .-]?\d{3}[ .-]?\d{4}|@|[<>]/i.test(ref))return 'reference safety'
 if(!/[0-9]/.test(base))return 'reference has no digits'
 if(!/^[A-Za-z0-9]/.test(base))return 'reference prefix'
 if(!/^[A-Za-z0-9][A-Za-z0-9 .#/_-]{0,59}$/.test(base)){
  if(/[()]/.test(base))return 'reference parentheses'
  if(/&(?:[a-z]+|#\d+);/i.test(base))return 'reference entity'
  return 'reference punctuation'
 }
 if(!/^[YN]$/.test(plan))return plan?'plan value':'plan absent'
 if(questions&&!date(questions))return 'question date'
 if(meeting&&(!date(meeting.slice(0,10))||!/^.{10} (?:[01]\d|2[0-3]):[0-5]\d$/.test(meeting)))return 'meeting clock'
}
export function websNotice(id,url,due,fields){
 if(websProblem(id,url,due,fields))return
 const [ref,plan,questions,meeting]=fields
 return ['WEBS ref '+ref,meeting&&'Pre-bid '+meeting+' (verify time, zone and attendance)',
  questions&&'Questions due '+questions,'Inclusion plan listed '+plan].filter(Boolean).join(' · ')
}
export function websCard(b,row,now){
 if(b.key!=='wa'||b.name!=='Washington WEBS'||b.state!=='WA'||b.stale!==false||b.initial!==false||
    b.historyGap||b.omitted!==0||!Array.isArray(b.webs)||row[6]||row[2]!==b.name)return
 const age=now-Date.parse(b.checked)
 if(!(age>=0&&age<=11*3600000))return
 const entries=b.webs.filter(x=>x[0]===row[0])
 if(entries.length!==1)return
 const [[id,due,title,fields]]=entries
 if(due===row[3]&&title===row[1])return websNotice(id,row[4],due,fields)
}

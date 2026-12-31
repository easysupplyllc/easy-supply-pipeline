// A posting date, question deadline or opening date is not a bid cutoff.
const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const date=/\b(?:(20\d\d)-(\d\d)-(\d\d)|(\d{1,2})[/-](\d{1,2})[/-](20\d\d)|(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? +(\d{1,2})(?:st|nd|rd|th)?,? +(20\d\d))\b/gi
const label=/\b(?:(?:bids?|responses?|proposals?|submissions?|offers?) +)?(?:due(?: date)?|deadline|closes?|closing(?: date)?|received (?:by|until))\s*[:–-]?\s*(?:on )?(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,? )?$/i
const header=/^(?:(?:bid|proposal|response|offer|submission|solicitation)s? +)?(?:due(?: date)?|deadline|closes?|closing(?: date)?)(?: (?:and|&|\/) time)?$/i
const unrelated=/\b(?:questions?|inquiries|clarifications?|walk[- ]through|conference|registration|rsvp|intent|pre[- ]?bid|mandatory|samples?|protests?|objections?|applications?|comments?)\b/i
function cutoff(s,column=false){
 const dates=[...s.matchAll(date)]
 if(dates.length!==1||unrelated.test(s))return null
 const [raw,y,m,d,mo,dd,yr,month,num,year]=dates[0]
 const prefix=s.slice(0,dates[0].index)
 if(column?prefix.trim()&&!label.test(prefix):!label.test(prefix))return null
 const value=[y||yr||year,m||mo||months.indexOf(month.slice(0,3).toLowerCase())+1,d||dd||num].map(x=>String(x).padStart(2,'0')).join('-')
 return Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value)?value:null
}
export function* deadlines(html,clean){
 // Reset column identity at each table. Do not infer positions across spans.
 for(const part of html.split(/<\/?table\b[^>]*>/i)){
  let count=0,index=-1,spans=false
  for(const [,tag,body] of part.matchAll(/<(tr|li|article|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)){
   const title=clean(body)
   if(tag.toLowerCase()==='tr'){
    const cells=Array.from(body.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi),m=>clean(m[1]))
    if(/\browspan\s*=/i.test(body))spans=true
    if(/<th\b/i.test(body)&&!/<td\b/i.test(body)){
     const hits=cells.flatMap((v,i)=>header.test(v)?[i]:[])
     index=hits.length===1&&!/colspan/i.test(body)?hits[0]:-1
     count=cells.length
     continue
    }
    if(index>=0){
     if(!spans&&cells.length===count&&!/colspan/i.test(body)&&!unrelated.test(title)){
      const due=cutoff(cells[index],true)
      if(due)yield {title,due}
     }
     continue
    }
   }
   if(title.length>280)continue
   const due=cutoff(title)
   if(due)yield {title,due}
  }
 }
}

// Commissioners' public notices only. Bid Express packets and the opening
// clock are outside this feed. Never follow links during refresh.
export function highlandCode(b){
 if(b.key==='county39071'&&b.fips==='39071'&&b.state==='OH'&&b.name==='Highland County, OH'&&
    b.format==='highland'&&b.limited===true&&b.url==='https://co.highland.oh.us/public-notices.html')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
export function highland(b,html,add,at){
 check(highlandCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 const split=page.split('<div class="padding-40px-all sm-padding-30px-all last-paragraph-no-margin editable" id="untitled-region-1">')
 check(split.length===2&&page.endsWith('</html>')&&!/<(?:base|template|noscript)\b/i.test(page)&&
  split[0].includes('<title>Public Notices | Highland County Ohio Commissioners</title>')&&
  split[0].includes('<meta property="og:url" content="'+b.url+'">')&&
  split[0].includes('>Public Notices</h3>')&&split[1].includes('Hillsboro, OH 45133'))
 const [body,tail]=split[1].split('</div> </div> <div class="row justify-content-center">')
 check(tail&&!/Bid Opening/i.test(tail+split[0]))
 const seen=new Set(),active=[]
 let latest='',blank=0
 const residue=body.replaceAll('&nbsp;',' ').replace(/<p(?: style="text-align: center;")?>|<\/p>/g,' ')
  .replace(/<a href="([^"<>]+)" target="_blank" rel="noopener(?: noreferrer)?">([^<>]*)<\/a>/g,(_,file,text)=>{
   // The verified template retains a whitespace-only legacy link.
   if(!text.trim()&&file==='RFQ%20legal notice.docx'){check(++blank===1);return ''}
   const id=/^([1-9]\d{2,8})_INVITATION%20TO%20BID\.pdf$/.exec(file)?.[1]
   const m=/^([A-Za-z0-9][A-Za-z0-9 ,.'()&-]{2,119}) - Bid Opening (\d\d?)\/(\d\d?)\/(20\d\d) @ (0?[1-9]|1[012]):([0-5]\d) (AM|PM)$/.exec(text.trim())
   check(id&&m&&!seen.has(id)&&!/@|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\b(?:closed|award|RFI|addendum|revised)\b/i.test(m[1]))
   seen.add(id)
   const date=m[4]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
   check(Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date))
   if(latest<date)latest=date
   if(date>=today)active.push(['Highland OH notice '+id,m[1],null,file,b.name,null,
    'Opening '+date+' · '+m[5]+':'+m[6]+' '+m[7]])
   return ''
  })
 check(!residue.trim()&&seen.size&&seen.size<=50&&(active.length||Date.parse(today)-Date.parse(latest)<=60*86400000))
 for(const row of active)add(...row)
}

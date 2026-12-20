// Observe only numeric links for the unfiltered ESBD route. No requests,
// issuer-supplied URLs, text, query strings or inferred result totals.
export function pageLinks(html){
 const targets=new Set()
 const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
 for(const [,attrs] of markup.matchAll(/<(?:a|link)\s+([^<>]{1,1024})>/gi)){
  // Tokenize attributes so data-href and text in a quoted title cannot qualify.
  for(const [,name,dq,sq,bare] of attrs.matchAll(/(?:^|\s)([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g)){
   if(name.toLowerCase()!=='href')continue
   const m=(dq??sq??bare).match(/^(?:(?:https:\/\/www\.txsmartbuy\.gov)?\/esbd\/?)?\?page=([1-9]\d{0,4})$/)
   if(m)targets.add(Number(m[1]))
   break
  }
 }
 return {highest:targets.size?Math.max(...targets):null}
}

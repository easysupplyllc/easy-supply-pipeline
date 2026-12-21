// A page link is evidence of navigation only. Never follow it or treat
// the issuer's page count as a total of active or eligible notices.
export function esbdPage(html,expected){
 const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
 const counts=[...markup.matchAll(/<p class="global-views-pagination-count">([^<]*)<\/p>/gi)]
 const claim=counts[0]?.[1].trim().match(/^Page\s+([1-9]\d{0,4})\s+of\s+([1-9]\d{0,4})\s+Pages?$/i)
 const collection=markup.split('data-view="ESBD.CollectionView"')
 // A truncated document, interstitial or cached copy of a different
 // page must not replace the register or mark the entire page missing.
 if(counts.length!==1||!claim||Number(claim[1])!==expected||Number(claim[2])<expected||
    collection.length!==2||counts[0].index>=collection[0].length||
    !/<\/body\s*>\s*<\/html\s*>/i.test(collection[1])||/<base\b/i.test(markup))throw Error('layout')
 const rows=collection[1].split('class="esbd-result-row"')
 if(rows.length<2||rows[0].includes('class="esbd-result-title"'))throw Error('layout')
 const blocks=rows.slice(1).map(row=>{
  const pair=row.split('class="esbd-result-title"')
  if(pair.length!==2)throw Error('layout')
  return pair[1]
 })
 const targets=new Set()
 for(const [,attrs] of markup.matchAll(/<(?:a|link)\s+([^<>]{1,1024})>/gi)){
  // Tokenize attributes so data-href and text in a quoted title cannot qualify.
  for(const [,name,dq,sq,bare] of attrs.matchAll(/(?:^|\s)([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g)){
   if(name.toLowerCase()!=='href')continue
   const m=(dq??sq??bare).match(/^(?:(?:https:\/\/www\.txsmartbuy\.gov)?\/esbd\/?|esbd)?\?page=([1-9]\d{0,4})$/)
   if(m)targets.add(Number(m[1]))
   break
  }
 }
 return {blocks,pageLinks:{highest:targets.size?Math.max(...targets):null,confirmed:expected}}
}

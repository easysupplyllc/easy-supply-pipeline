// Match named products only. A county directory may still carry the
// original filter flag until the next full issuer download. The broader
// title search can surface a lead without changing that saved evidence.
// Only named packaging formats. A material, its contents or a
// collection contract on its own does not establish a product order.
const containers=/\b(?:printed[ -]+egg[ -]+(?:stock[ -]+)?cartons?|F[ -]+style[ -]+HDPE[ -]+(?:closed[ -]+head[ -]+)?(?:UN[ -]+rated[ -]+)?(?:plastic[ -]+)?containers?)\b/i
const unrelated=/\b(?:collect(?:ion|ing)?|transportation|recycl\w*|disposal|removal|waste|filling|filled|molds?|caps?|lids?|crushers?|labels?|replacement parts?)\b/i
// Whole product titles only. A sign installation or a sale of
// surplus materials must not enter the queue on a component name.
const signStock=/^(?:(?:(?:ITB|IFB|RFQ|RFB) +)?#?\d{2,4}-\d{2,7} +)?(?:supply and delivery of +)?(?:aluminum[ -]sign[ -]blanks?|(?:road|traffic)[ -]sign[ -]sheeting)(?: +\((?:(?:ITB|IFB|RFQ|RFB) +)?#?\d{2,4}-\d{2,7}\))?$/i
const terms=[
 ['Bulk supplies',signStock],
 ['Apparel & uniforms',/\b(?:custom(?:[ -]+(?:screen[ -]?)?printed)?|(?:screen[ -]?)?printed|imprinted|embroidered|promotional|logo(?:ed)?|branded)[ -]+(?:(?:golf|staff|team)[ -]+shirts?|shirts?|polos)\b/i],
 ['Institutional bags',/\brecruit[ -]+bags?\b/i],
 ['Foodservice disposables',/\bcook[ -]+chill[ -]+(?:cooking[ -]+)?bags?\b/i],
 ['Institutional textiles',/\bcooling[ -]+towels?\b/i],
 ['Bulk supplies',/\bsanitary[ -]+paper[ -]+(?:supplies|products)\b/i],
 ['School supplies & kits',/\b(?:classroom\s*(?:and|&)\s*office|office\s*(?:and|&)\s*classroom)\s+supplies\b/i]
]
const service=/\b(?:equipment|machines?|press(?:es)?|design|printing|printers?|dispensers?|holders?|sealers?|rental|laundry|cleaning|maintenance|repair|software|consulting|services?)\b/i
export function supplyTerms(title){
 if(!title||service.test(title))return []
 const groups=terms.filter(([,pattern])=>pattern.test(title)).map(([group])=>group)
 if(containers.test(title)&&!unrelated.test(title))groups.push('Packaging')
 return groups
}

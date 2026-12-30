// Match named products only. A county directory may still carry the
// original filter flag until the next full issuer download. The broader
// title search can surface a lead without changing that saved evidence.
const terms=[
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
 return terms.filter(([,pattern])=>pattern.test(title)).map(([group])=>group)
}

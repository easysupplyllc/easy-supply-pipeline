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
// These school listings describe the supply period in the title.
// The closing day and the identity of each round still come from the board.
const month='(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'
const date=month+' (?:0?[1-9]|[12][0-9]|3[01]), 20[0-9]{2}'
const schoolPaper=new RegExp('^(?:mid[ -]year )?instructional and paper (?:- similar [1-9][0-9]?|'+date+' - '+date+')$','i')
// Only a named decorated bag, with an optional solicitation code.
// Do not promote bag ordinances, recycling, fees or printing equipment.
const shopper=/^(?:print(?:ed)?|imprinted|logo(?:ed)?|custom(?:[ -]printed)?|branded|promotional)[ -]+(?:(?:fold[ -]?away|foldable|reusable)[ -]+)?(?:shopper|shopping)[ -]+bags?(?: \((?=[A-Z0-9-]*\d)[A-Z0-9-]{4,40}\))?$/i
// A purchasing cooperative can solicit a whole school supply catalog.
// Screen only the named catalog. Its contents and volumes are unknown.
const schoolCatalog=/^(?:[A-Z][A-Z.'-]{1,29} ){0,4}Schools (?:Council|Cooperative) Supply Catalog(?:ue)?$/i
// Ignore a single explicit rebid marker for classification only.
// The complete issuer title still identifies the screening receipt.
const catalogRound=/^re-?bid(?:: | [-–—] )| (?:[-–—] re-?bid|\(re-?bid\))$/i
// Whole product titles only. Exclude servicing, filling and disposal
// contracts. An index suffix is not evidence of a separate issuer bid.
const restroomPaper=/^(?:(?:supply and delivery|purchase) of )?(?:(?:[1-4]|one|two|three|four)[ -]ply )?(?:toilet[ -]paper|bath(?:room)?[ -]tissue)(?: rolls?)?$/i
const sandBags=/^(?:(?:supply and delivery|purchase) of )?(?:(?:empty|unfilled|woven polypropylene|burlap) )?sand[ -]?bags?(?: - SW)?$/i
// Stock titles, with an optional model or case count. Do not admit
// dispensers, repairs or machine parts merely because they use towels.
const towels=/^(?:(?:[A-Z][A-Z-]{1,24} [A-Z]{1,6}\d{3,8} \d{3,8} )?center[ -]pull hand towels?|towels? *- *paper(?: blue)?, windshield(?: #\d{1,6})?(?:, [1-9]\d{0,3} PK\/CS)?)(?: \((?:QQ |RQ)\d{5,9}\))?$/i
// Only a decorated writing instrument as the entire purchase.
// No medical pens, livestock pens, refills, machinery or print services.
const decoratedPens=/^(?:(?:supply and delivery|purchase) of )?(?:promotional|(?:screen[ -])?printed|imprinted|branded|logo(?:ed)?|custom[ -](?:im)?printed)[ -](?:(?:ball[ -]?point|gel|retractable|stylus)[ -])?pens?$/i
// Only supply titles. Keep gown rentals, ceremony services and
// traffic control contracts out of the product screen.
const regalia=/^(?:purchase of |supply and delivery of )?graduation regalia(?: \(20\d\d\))?(?: \/ WPS)?$/i
const cones=/^(?:purchase of |supply and delivery of )?traffic cones$/i
const terms=[
 ['Apparel & uniforms',regalia],
 ['Workwear & safety',cones],
 ['Promotional goods',decoratedPens],
 ['Bulk supplies',towels],
 ['Cleaning supplies',towels],
 ['Bulk supplies',restroomPaper],
 ['Cleaning supplies',restroomPaper],
 ['Emergency supplies',sandBags],
 ['Bulk supplies',/^(?:[A-Z0-9-]{6,22} )?(?:pressure[ -]sensitive(?: adhesive)?|carton[ -]sealing|packaging|packing) tape(?: rolls?)?$/i],
 ['Bags & backpacks',shopper],
 ['School supplies & kits',schoolPaper],
 ['Bulk supplies',/^(?:annual )?(?:square|perforated) sign posts$/i],
 ['Bulk supplies',signStock],
 ['Bulk supplies',/^(?:BTD[ -])?sign posts (?:&|and) sleeves$/i],
 ['Apparel & uniforms',/\b(?:custom(?:[ -]+(?:screen[ -]?)?printed)?|(?:screen[ -]?)?printed|imprinted|embroidered|promotional|logo(?:ed)?|branded)[ -]+(?:(?:golf|staff|team)[ -]+shirts?|shirts?|polos)\b/i],
 ['Institutional bags',/\brecruit[ -]+bags?\b/i],
 ['Foodservice disposables',/\bcook[ -]+chill[ -]+(?:cooking[ -]+)?bags?\b/i],
 ['Institutional textiles',/\bcooling[ -]+towels?\b/i],
 ['Bulk supplies',/\bsanitary[ -]+paper[ -]+(?:supplies|products)\b/i],
 ['School supplies & kits',/\b(?:classroom\s*(?:and|&)\s*office|office\s*(?:and|&)\s*classroom)\s+supplies\b/i]
]
const service=/\b(?:equipment|machines?|press(?:es)?|design|printing|printers?|dispensers?|holders?|sealers?|rental|laundry|cleaning|maintenance|repair|software|consulting|services?)\b/i
// Some equipment listings abbreviate LAUNDRY before a stock number.
// Raw inputs for a manufacturing process are not finished supplies.
export const chemicalInputs=title=>/^chemicals for (?:janitorial (?:and|&) )?laundry products? manufacturing$/i.test(title)
export const laundryTumbler=title=>/\b(?:(?:drying|laundry)[ -]+tumblers?|tumblers?[, ]+laundr(?:y)?)\b/i.test(title)
// A bundled facilities contract merits a scope check only when it
// explicitly includes both supply categories. Keep service-only titles out.
export const mixedFacilities=title=>/^(?:facility solutions [-–] MRO, )?janitorial (?:&|and) food ?service supplies and services(?: \([A-Z]{2,6}-\d{2}-\d{5}-\d{4}\))?$/i.test(title)
// A combined purchase can require local fitting or other services.
// Never infer a product order from shoe repair or fitting alone.
export const safetyShoes=title=>/^(?:purchase of |supply and delivery of )?safety shoes(?: (?:and|&) services)?$/i.test(title)
export function supplyTerms(title){
 // A camp can solicit supplies and equipment together. Check lot
 // eligibility before sourcing. A camp services contract is separate.
 if(/^food service supplies and equipment for (?:[a-z]+ ){1,5}camp(?: and (?:[a-z]+ ){1,5}camp)?$/i.test(title)&&
    !/cancel|withdraw|award|rental|repair|maintenan|installation|consulting/i.test(title))return ['Bulk supplies']
 if(safetyShoes(title))return ['Workwear & safety']
 if(mixedFacilities(title))return ['Cleaning supplies']
 if(/^non[ -]?food products for (?:the )?school nutrition program(?: \([A-Z]{2,8}-IFB-SN-20\d\d-\d{2}\))?$/i.test(title))return ['Bulk supplies']
 // WEBS prefixes amendments in the directory only. Preserve the
 // license restriction in the title and require an eligibility check.
 if(/^(?:Amended 20\d\d-\d\d-\d\d · )?(?:RFQQ? )?Promotional (?:&|and) Branded Products(?: *[-–] *Restricted Licensees)?$/i.test(title))return ['Promotional goods']
 // The word service here describes the cafeteria supplies.
 if(/^(?:FNS|food ?service|cafeteria) packaging supplies$/i.test(title))return ['Packaging']
 // Child Nutrition Services names the buyer. Mixed lots still require review.
 if(/^paper supplies(?: (?:and|&) chemicals)? for child nutrition services$/i.test(title))return ['Bulk supplies']
 if(!title||service.test(title))return []
 const groups=terms.filter(([,pattern])=>pattern.test(title)).map(([group])=>group)
 const catalog=typeof title==='string'&&/catalog/i.test(title)&&title.replace(catalogRound,'')
 if(catalog&&schoolCatalog.test(catalog)&&!/\b(?:cancel(?:l?ed|lation)|withdrawn|sale|of|for|construction|surplus|renewal|award|hosting|management|re-?bid(?:ding)?)\b/i.test(catalog))
  groups.push('School supplies & kits')
 if(containers.test(title)&&!unrelated.test(title))groups.push('Packaging')
 return groups
}

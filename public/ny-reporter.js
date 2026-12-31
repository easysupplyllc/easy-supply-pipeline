// A single public results page. No login, ad details, or PDF downloads.
// CR numbers identify notices. An agency's internal bid number is separate.
const filters=[3,4,6,11,20,14,22,24].map(n=>'Categories%5B%5D='+n)
const query=['AdTypes%5B%5D=1',...filters,'DateFilter=All','Skip=0','Sort=-DateIssued','Status=Open','Top=50'].join('&')
export const reporter='https://www.nyscr.ny.gov/Ads/Search?'+query

// A literal unzoned receipt note, never an automatic expiration time.
// Ignore all other prose, including contact details and submission URLs.
export function reporterTime(note,due){
 const m=/^All Bids are due on or before ([A-Z][a-z]+) ([1-9]|[12]\d|3[01]), (20\d\d), by ((?:1[012]|[1-9])(?::[0-5]\d)?[ap]m)$/.exec(note)
 if(!m||note.length>58)return
 const month='January February March April May June July August September October November December'.split(' ').indexOf(m[1])+1
 if(month&&due===m[3]+'-'+String(month).padStart(2,'0')+'-'+m[2].padStart(2,'0')&&
    Number.isFinite(Date.parse(due))&&new Date(due).toISOString().startsWith(due))return m[4]
}

// Some secondary listings use the issuer's entire receipt sentence as
// the reference. Require a unique match on both sides and preserve
// separate work for changed dates, unavailable sources and tracked items.
export function reporterCopies(ads,index,tracked){
 const pairs=new Map(),titles=new Map(),links=new Map()
 for(const ad of ads){
  if(ad.state!=='NY'||ad.href!==reporter)continue
  titles.set(ad.label,titles.has(ad.label)?null:ad)
 }
 for(const row of index){
  if(row.state!=='NY')continue
  links.set(row.href,links.has(row.href)?null:row)
 }
 const matches=new Map()
 for(const copy of links.values()){
  if(!copy||!copy.fit||copy.missingSince||copy.buyer!=='New York · verify issuer'||
     !/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/[1-9]\d*\.htm$/.test(copy.href)||
     !reporterTime(copy.id,copy.due))continue
  const suffix=' ('+copy.id+')'
  if(!copy.label?.endsWith(suffix))continue
  const ad=titles.get(copy.label.slice(0,-suffix.length))
  if(!ad||ad.label.length<30||!ad.fit||ad.missingSince||ad.due!==copy.due||ad.close!==copy.id||
     !/^\d{7}$/.test(ad.id)||!ad.buyer||!ad.posted||ad.posted!==copy.posted||ad.posted>ad.due||
     /\b(?:cancell?ed|withdrawn|postponed|rescinded|revised|addendum|amended)\b/i.test(ad.label))continue
  matches.set(ad,matches.has(ad)?null:copy)
 }
 for(const [ad,copy] of matches)if(copy&&!ad.held&&!copy.held&&!tracked(ad)&&!tracked(copy)){
  pairs.set(copy.row,ad.row)
 }
 return pairs
}

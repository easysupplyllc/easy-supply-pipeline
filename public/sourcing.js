// Only apply reviewed rules to the exact solicitation revision. No inferred approval.
export const baseline=60
const terms={
 '017':{sourceHash:'20b1059d8f3c163da0924633530d1fb147fced7db2e7096480d06a171795d1c7',origin:'Overseas partners permitted',quote:'Disclose manufacturing partners. Confirm the country and licensing before quoting. Start licensing within one month of award and complete it before the first branded order.',ref:'APSU Q&A p. 8, questions 31–33',note:'State turnaround with shipping. Longer lead times need case-by-case review. The invitation defaults to 10 business days if omitted.'},
 '011':{origin:'Printing unrestricted',quote:'Price genuine Gildan 8000 and 8000B. Printing location is unrestricted. Verify subcontractor approval and garment origin.',ref:'Addendum 1 p. 6',fixed:'2027-03-16',note:'All sites by March 16. Allow for physical proof approval.'},
 '018':{fixed:'2027-02-12',note:'Guam delivery after proof approval. Include that review in the schedule.'},
 '023':{days:14,window:'2–3 weeks after proof',note:'Plan to the early end after signed licensing proof. Allow up to 21 days only if confirmed.'},
 '046':{origin:'Domestic preference',quote:'Check the member’s funding and order terms before choosing a factory. A preference alone does not confirm a ban.',ref:'Invitation pp. 24 and 54',business:10,note:'Default unless a different term is accepted. Invitation only. Verify specifications.'},
 '050':{origin:'Domestic clause · check scope',quote:'Obtain a U.S. option. Confirm whether food and agricultural sourcing terms cover disposable cutlery.',ref:'General conditions p. 10',note:'Check sample timing separately from warehouse releases.'},
 '051':{stock:'Twice weekly',note:'Price warehouse stock and replenishment separately. Confirm lead time per release.'},
 '052':{days:30,window:'30 days from order'},
 '053':{days:30,window:'30 days from PO'},
 '054':{note:'Samples within five business days on request. Confirm the separate order delivery window.'},
 '055':{days:30,window:'30 calendar days from PO',note:'One complete drop. Confirm the PO limit in PHLContracts. The revised specification asks for a delivery estimate.',ref:'A1 specification and delivery review'},
 '056':{origin:'U.S. production only',quote:'Quote a U.S. factory only. No offshore contract performance, including subcontracted work.',ref:'IFB 2498 p. 25',fixed:'2027-04-15',note:'First estimated release. Also check August 20 and November 15. Diploma sample required with bid.'},
 '057':{days:15,window:'15 days per release'},
 '058':{fixed:'2027-05-31',note:'Allow time for all ten delivery sites.'},
 '059':{business:15,note:'Verify the line schedule showing 15 days after award against the written release terms.'},
 '063':{days:30,window:'30 calendar days from PO'},
 '065':{note:'Buyer delivery date missing. Confirm before promising a schedule. Duty language does not establish import eligibility.'},
 '068':{origin:'U.S. rule at $25,000+',quote:'Quote U.S. production at or above $25,000 unless a documented exception applies. Obtain proof. Verify value and exceptions before using imports.',ref:'Exhibit A p. 14',stock:'Local fitting and stock',note:'Local fitting capacity is a separate requirement.'},
 '069':{days:10,window:'10 days after each order'},
 '070':{note:'Offer a firm arrival date including inside placement. Verify the latest permitted date.'},
 '071':{origin:'Conditional Buy America',quote:'Confirm FTA funding and award value. For FTA funding over $150,000, obtain U.S. pricing and check certification before quoting.',ref:'IFB 219991 pp. 5, 23, 44',note:'Five business days from shipping notice to receipt. This limits transit, not the full production cycle. Confirm the trigger.',transit:5},
 '072':{days:30,window:'30 days per order'},
 '073':{days:30,window:'30 calendar days from order',origin:'Check product scope',quote:'The China reference concerns covered telecommunications. Confirm printing origin separately.',ref:'RFP p. 8',note:'A different delivery term requires acceptance.'},
 '074':{note:'Quote a firm arrival date and verify buyer acceptance.'},
 '075':{note:'Quote a firm arrival date and verify buyer acceptance.'},
 '077':{stock:'Twice weekly',note:'Shortages must be filled in five days. Decline without guaranteed local replenishment.',ref:'Solicitation p. 9'},'079':{stock:'Twice weekly',note:'Shortages must be filled in five days. Decline without guaranteed local replenishment.',ref:'Solicitation p. 9'},'080':{stock:'Twice weekly',note:'Shortages must be filled in five days. Decline without guaranteed local replenishment.',ref:'Solicitation p. 9'},
 '078':{note:'Orders start after July 1. Verify the time allowed per release.'},
 '083':{note:'State a realistic lead time including inside delivery to multiple schools.'},
 '084':{fixed:'2027-04-02',note:'First delivery. Check May 14 and later written releases independently.'},
 '085':{business:15,note:'Exclude weekends and holidays. U.S. inventory is a timing strategy. Verify manufacturing origin separately.'},
 '086':{stop:true,window:'48 City business hours',ref:'Addendum 1, question 3',note:'The City counts 8 am to 5 pm weekdays, excluding closures. Treat as a rush order and decline under the standard policy.'},
 '087':{origin:'Origin disclosure',quote:'Request manufacturing country and tariff breakdown. Confirm the proposed origin is acceptable.',ref:'Iowa DOT event p. 7'},
 '088':{days:30,window:'30 days per order'}
}
const versions={"017":"2026-12-18-QA-20b1059d","011": "2026-12-22-A1", "018": "2026-12-21-R01", "023": "2026-12-20-R02", "046": "2026-10-13-R01", "050": "2026-12-16-R01", "051": "2026-12-18-A5", "052": "2026-12-17-R01", "053": "2026-12-17-R01", "054": "2026-12-14-R01", "055": "2026-12-18-A1", "056": "2026-12-20-R01", "057": "2026-12-20-R01", "058": "2026-12-20-R01", "059": "2026-12-20-R01", "063": "2026-12-20-R01", "065": "2026-12-20-R01", "068": "2026-12-20-R01", "069": "2026-12-20-R01", "070": "2026-12-20-R01", "071": "2026-12-20-R01", "072": "2026-12-20-R01", "073": "2026-12-20-R01", "074": "2026-12-20-R01", "075": "2026-12-20-R01", "077": "2026-12-20-R01", "078": "2026-12-21-R01", "079": "2026-12-21-R01", "080": "2026-12-21-R01", "083": "2026-12-21-R01", "084": "2026-12-18-A1", "085": "2026-12-21-R01", "086": "2026-12-21-R01", "087": "2026-12-21-R01", "088": "2026-12-21-R01"}
const dateBefore=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')-n*86400000).toISOString().slice(0,10)
export function screenDelivery(text=''){
 // Matching only a fragment can mistake exceptions or another clock
 // for a binding delivery term. Keep the full review visible instead.
 if(typeof text!=='string'||text.length>500)return {}
 const window=text.trim().replace(/\.$/,'')
 const hit=/^(?:FOB\s+)?(?:delivered|delivery|fulfillment|arrival)\s+(?:is\s+)?(?:required\s+)?within\s+(one|seven|five|\d{1,3})(?:\s*\((\d{1,3})\))?\s+(?:(business|working|calendar)\s+)?(days?|weeks?)\s+(?:after|from|of)\s+(?:(?:receipt of )?(?:each |the |a |an )?(?:purchase orders?|orders?|PO)|(?:purchase order|order|PO) receipt)$/i.exec(window)
 if(!hit)return {}
 const [,n,alias,unit,period]=hit
 const count=Number(n)||({one:1,seven:7,five:5})[n.toLowerCase()]
 const days=count*(/^week/i.test(period)?7:1)
 if(!days||days>365||alias&&Number(alias)!==count)return {}
 if(/business|working/i.test(unit||''))return /^day/i.test(period)?{business:count}:{}
 return {days,window}
}
export function sourcing(p){
 const key=p.id.slice(3)
 const bound=versions[key]&&versions[key]===p.revision
 const t=bound?terms[key]||{}:(!versions[key]&&p.review?.version&&p.review.version===p.revision?screenDelivery(p.review.delivery):{})
 const origin=t.origin||'Origin unconfirmed'
 const quote=t.quote||'Confirm manufacturing country and restrictions before using China pricing. Request a U.S. alternative.'
 let window=t.window||'Delivery window unconfirmed',timing='Verify timing',gap=null
 const stop=!!t.stop||t.days<=7||t.business<=5
 if(stop){
  timing='No-go · rush fulfillment'
  if(t.business)window=t.business+' business days'
 }
 else if(t.stock){timing='Stock needed';window=t.stock}
 else if(t.transit){timing='Check transit';window=t.transit+' business days after shipping notice'}
 else if(t.days){
  gap=baseline-t.days
  timing=gap>0?'Cut '+gap+' days':'Within baseline'
 }else if(t.business){
  window=t.business+' business days'
  timing=t.business<=20?'Expedite · confirm calendar':'Check business calendar'
 }else if(t.fixed){
  window='Deliver by '+t.fixed
  const last=dateBefore(t.fixed,baseline)
  timing='Order by '+last
  if(p.due&&p.due.slice(0,10)>last)timing='Expedite · order needed by '+last
 }
 return {...t,stop,origin,quote,window,timing,gap,ref:t.ref||(bound||t.days||t.business?'Current delivery review':'Verify current documents')}
}
export function compare(t,values){
 if(t.stop||t.days<=7||t.business<=5)return 'No-go under the one-week fulfillment rule.'
 if(!Array.isArray(values)||values.length!==4||[...values].some(v=>
  typeof v==='string'?!/^\d{1,3}$/.test(v):!Number.isInteger(v)||v<0||v>999))return 'Enter all four calendar-day estimates. Use 0 for steps that do not apply.'
 const total=values.reduce((n,v)=>n+Number(v),0)
 if(total===0)return 'Confirm a nonzero door-to-door lead time.'
 if(t.fixed)return total+' days total. Order by '+dateBefore(t.fixed,total)+'. Confirm the actual order date.'
 if(!t.days)return total+' days total. Confirm the buyer’s calendar and delivery trigger before comparing.'
 const diff=t.days-total
 return total+' days total · '+(diff<0?-diff+' days late':diff+' days to spare')+'. Timing only. Verify origin separately.'
}

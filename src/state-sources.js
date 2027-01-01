// Only statewide opportunity feeds. A local buyer, agency, statewide award file,
// national keyword result or active school board cannot fill a state portal gap.
export const stateFeeds={
 AL:['albuilds'],HI:['hiebuys'],ID:['iddpw'],MN:['mnosp'],MO:['mofmdc'],MS:['msdfa'],AR:['arosp'],GA:['jgGeorgia'],MT:['jgStateOfMontana'],NM:['jgStateOfNewMexico'],NY:['nyogs','nyscr'],AK:['ak'],AZ:['az'],DE:['de'],IA:['ia','jgDASIowa'],IL:['il2','ilcdb'],IN:['in'],
 LA:['lapac'],MA:['ma2','madsb'],NE:['neb'],NJ:['nj2','njdpp'],NV:['nv2'],OR:['or2'],PA:['pa'],
 SC:['sc','scmore'],TX:['tx'],UT:['bfutah'],VT:['vt'],WA:['wa']
}
// Official directions for manual discovery where we have no state
// feed. Reviewing instructions does not establish listing or packet
// access. Never treat a vendor portal name as a monitored source.
export const stateGuides=new Map([
 ['AL',['Alabama Buys','https://procurement.staars.alabama.gov/LoginExternal/Pages/LoginAnnouncements.html',
  'Use Registration and Opportunities to browse Alabama Buys without registering. Check STAARS Public Access for professional services RFPs during the transition. Existing VSS suppliers without an Alabama Buys login should contact the help desk before registering again.','2026-12-30']],
 ['CA',['Cal eProcure','https://fiscal.ca.gov/user-support/cal-eprocure-resources/',
  'Search the California State Contracts Register (CSCR) for advertised bids. Cal eProcure lists statewide purchasing agreements in a separate search.']],
 ['CO',['Colorado VSS and CDOT','https://vss.state.co.us/vendor-topics/solicitations/faqs/accessing-and-viewing-solicitations-faqs',
  'Colorado reported Vendor Self Service offline on Jan 1, 2027. Check the state notice for restoration and confirm deadlines with the issuer. For transportation goods and services, use the CDOT Business Center. Cities and counties post separately.','2027-01-01']],
 ['CT',['CTsource','https://portal.ct.gov/das/procurement-programs-and-services/ctsource',
  'Search the Bid Board by keyword, commodity or agency without registering. Electronic responses require registration.']],
 ['FL',['MyFloridaMarketPlace','https://www.dms.myflorida.com/business_operations/state_purchasing/myfloridamarketplace/mfmp_vendors/requirements_for_vendor_registration',
  'Search both the Vendor Information Portal (VIP) and SAP Business Network for opportunities. State vendors need a VIP account.']],
 ['ID',['IPRO','https://purchasing.idaho.gov/faqs/',
  'The Division of Purchasing project report includes planned purchases. Check IPRO for an open solicitation, current documents and the response deadline.','2026-12-30']],
 ['KS',['Kansas eSupplier','https://admin.ks.gov/offices/procurement-contracts/bidding--contracts',
  'Check Bid Solicitations for eSupplier notices and Additional Bid Opportunities for separate postings. The state lists bidder registration separately.']],
 ['KY',['Vendor Self Service','https://www.education.ky.gov/districts/business/Pages/default.aspx',
  'Select Public Access in VSS for state agency solicitations. The Department of Education requires vendor registration through the Finance and Administration Cabinet.']],
 ['MD',['eMaryland Marketplace Advantage','https://procurement.maryland.gov/how-to-do-business-with-the-state-of-maryland/',
  'Maryland agencies, local governments and schools post on eMMA. Registered businesses receive notices for their selected NAICS codes.']],
 ['ME',['Maine VSS','https://www.maine.gov/dafs/bbm/procurementservices/vendors',
  'For goods, use Public Access in Vendor Self-Service (VSS) to find Requests for Quotations (RFQs). Maine moved solicitations to VSS on October 1, 2025.']],
 ['MI',['SIGMA VSS','https://www.michigan.gov/dtmb/procurement/contractconnect/vendor-opportunity-dashboard',
  'Check SIGMA VSS for open bids. The weekly opportunity dashboard includes planned projects and may omit opportunities.']],
 ['MO',['MissouriBUYS','https://missouribuys.mo.gov/bid-board',
  'Use the MOVERS board for solicitations issued on or after September 18, 2024. The older board covers earlier notices.']],
 ['MS',['MAGIC','https://www.dfa.ms.gov/vendors',
  'Registered Mississippi vendors can search for RFx notices, subscribe to product alerts and respond electronically through MAGIC.']],
 ['NC',['eVP','https://eprocurement.nc.gov/viewing-and-responding-solicitations-evp/download',
  'Formal solicitations are public on eVP. Nightly alerts match commodity codes. Ariba responses require active NC eProcurement status and a sourcing contact.']],
 ['ND',['NDBuys','https://www.omb.nd.gov/doing-business-state/bidders/bidding-opportunities-and-resources/suppliers-viewing-and-responding',
  'North Dakota directs suppliers to Open Opportunities for state and university listings. Registration is required to respond.']],
 ['NH',['NH Bureau of Purchase and Property','https://www.nheconomy.com/new-hampshire-apex-accelerator/government-markets/state-government',
  'Start with Purchase and Property for most state goods. Check agency websites for specialized purchases and USNH Purchasing for university opportunities.']],
 ['OH',['OhioBuys','https://dam.assets.ohio.gov/image/upload/v1755169998/procure.ohio.gov/pdf/Bidders_Suppliers/OhioBuysTraining/S-11_OhioBuys_Accessing_and_Reviewing_the_Public_Solicitations_JA.pdf#page=1',
  'Choose Public Solicitations on OhioBuys. After the browser check, filter by keyword, commodity, solicitation ID or status.']],
 ['OK',['Oklahoma Supplier Portal','https://oklahoma.gov/content/dam/ok/en/omes/documents/supplier-bid-submission-guide-UA.pdf',
  'In Bidding Opportunities, select Public Events. Participation requires a bidder or supplier login. Closed bids leave public view during evaluation.']],
 ['RI',['Ocean State Procures','https://ridop.ri.gov/vendor-resources/all-solicitations',
  'Check OSP for state bids and master price agreements. Register to bid in OSP. Use RIVIP for municipal, school and other external notices.']],
 ['SD',['ESM Solutions','https://www.sd.gov/kb_view.do?sys_kb_id=4fa24c8c4739cf10854b61d2e16d435c&sysparm_class_name=kb_template_kcs_article',
  'Use South Dakota’s vendor link for invitations for bids, quotes and proposals. The agency link is for state buyers.']],
 ['TN',['Edison','https://www.tn.gov/content/tn/generalservices/procurement/central-procurement-office--cpo-/supplier-information.html',
  'Browse bids without registering. Tennessee requires Edison registration for awards and alerts. Select category codes for email notifications.']],
 ['VA',['eVA','https://dgs.virginia.gov/procurement/statewide-procurement/types-of-solicitations',
  'Virginia lists active solicitations on the public bulletin board. Registered vendors receive alerts for matching commodities or services.']],
 ['WI',['VendorNet','https://doa.wi.gov/DEO/VendorNetUserGuide.pdf#page=3',
  'Browse without registering. VendorNet includes state agencies, UW campuses and participating municipalities. Register on eSupplier for alerts and follow each notice’s response instructions.']],
 ['WV',['wvOASIS','https://www.state.wv.us/admin/purchase/oasis.html',
  'In Vendor Self-Service, choose View Published Solicitations. Search by category or keyword, open the solicitation number and check Attachments for the final assembly and other files.']],
 ['WY',['Public Purchase','https://ai.wyo.gov/divisions/general-services/purchasing/bid-opportunities',
  'Wyoming Purchasing uses Public Purchase for distribution and responses. Vendor registration can take up to 24 hours.']]
])

export const forecasts={ID:['iddop'],MO:['moplan1','moplan2']}
// The directory and replay harness use the same state assignments.
// Do not rebuild the county health report to identify a statewide capture.
export function sourceIndex(boards,core){
 const groups=new Map(),result=new Map()
 for(const b of [...core,...boards]){
  const k=['tx','scmore'].includes(b.format)?b.format:b.key
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push(b)
 }
 for(const state of [...new Set([...Object.keys(stateFeeds),...stateGuides.keys()])].sort()){
  const pages=new Map()
  for(const [kind,keys] of [['portal',stateFeeds[state]],['forecast',forecasts[state]]]){
   for(const key of keys||[]){
    if(!groups.has(key))throw Error('Missing statewide source: '+key)
    for(const board of groups.get(key)){
     if(pages.has(board.key))throw Error('Duplicate statewide source: '+board.key)
     pages.set(board.key,{kind,board})
    }
   }
  }
  result.set(state,{pages,manual:stateGuides.get(state)?.[1]})
 }
 if(result.size!==50)throw Error('Incomplete state inventory')
 return result
}

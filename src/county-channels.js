// Public guidance only. No tenant requests, packet claims or changes to
// the monitored URLs. Bind each qualification to the exact county board.
const channels=new Map([
 ['cosanjuancountywa',['WA','www.sanjuancountywa.gov','https://www.sanjuancountywa.gov/2074/Current-Bid-Documents',
  'County board only. San Juan County also posts Public Works bid documents separately and uses MRSC vendor rosters.']],
 ['uswhitmancounty',['WA','www.whitmancounty.gov','https://www.whitmancounty.gov/516/Engineering-Projects-Related-Documents',
  'County board only. Whitman County lists engineering bids separately. Confirm dates on the notice.']],
 ['coklickitatcounty',['WA','www.klickitatcounty.gov','https://www.klickitatcounty.gov/sitemap',
  'County board only. The Klickitat County site map lists Goods & Services Bidding and Bid Results under Public Works.']],
 ['usmonroecountyfl',['FL','www.monroecounty-fl.gov','https://www.monroecounty-fl.gov/134/Purchasing-Administrative-Oversight',
  'County board only. Monroe County lists open bid opportunities on Bonfire.']],
 ['cosummitcountyutah',['UT','www.summitcountyutah.gov','https://www.summitcountyutah.gov/2629/Requests-for-Proposals-RFPs-Bids',
  'County board only. Summit County distributes solicitations through Utah Public Procurement Place (U3P).']],
 ['cowasatchcounty',['UT','www.wasatchcounty.gov','https://www.wasatchcounty.gov/398/RFPs-and-Bids',
  'County board only. Wasatch County also publishes requests on a separate RFPs and Bids page.']],
 ['city258',['CO','www.broomfield.org','https://broomfield.org/1737/How-to-do-Business-with-Broomfield',
  'City and county board only. Formal solicitations are advertised on BidNet.']],
 ['uslogancountyco',['CO','www.logancountyco.gov','https://www.logancountyco.gov/264/Links',
  'Logan County board only. Check BidNet for additional notices and addenda.']],
 ['county08093',['CO','www.parkcountyco.gov','https://www.parkcountyco.gov/87/Public-Works',
  'County board only. Public Works also posts on BidNet.']],
 ['city250',['TX','www.bexar.org','https://www.bexar.org/581/Purchasing-Department',
  'County board only. Supplier portal and CivCast are separate.']],
 ['coepcountytx',['TX','www.epcountytx.gov','https://www.epcounty.com/892/List-of-Bids',
  'County board only. Formal solicitations are on Ion Wave.']],
 ['usdentoncounty',['TX','www.dentoncounty.gov','https://www.dentoncounty.gov/1434/Bid-Opportunities',
  'County board only. Denton uses Bonfire and requires registration for full documents.']],
 ['city294',['WA','www.snohomishcountywa.gov','https://www.snohomishcountywa.gov/3706/Purchasing-Portal',
  'County board only. Snohomish lists current bids on ProcureWare.']],
 ['city111',['PA','www.chesco.org','https://www.chesco.org/174/Procurement-General-Services',
  'County board only. Chester lists bids, RFPs and RFQs on Public Purchase.']],
 ['ussarpy',['NE','www.sarpy.gov','https://www.sarpy.gov/270/Purchasing',
  'County board only. Sarpy also uses eBid for electronic bidding.']],
 ['uslucascountyoh',['OH','www.lucascountyoh.gov','https://lucascountyoh.gov/3322/Bid-Opportunities',
  'County board only. Lucas lists bids on Oracle and Bid Express.']],
 ['city14',['VA','www.charlottesville.gov','https://www.charlottesville.gov/912/Bids-Proposals',
  'City board only. Charlottesville conducts solicitations through OpenGov.']],
 ['cokwc',['VA','www.kwc.gov','https://www.kwc.gov/226/Procurement',
  'County board only. King William posts all formal procurement on eVA.']],
 ['cowarrencountyva',['VA','www.warrencountyva.gov','https://warrencountyva.gov/185/Procurement',
  'County board only. Warren lists bids, proposals and awards on eVA.']],
 ['city39',['MD','www.frederickcountymd.gov','https://www.frederickcountymd.gov/2706/Vendor-Registration',
  'County board only. Frederick publishes solicitations on OpenGov.']],
 ['coburlingtoncountynj',['NJ','www.burlingtoncountynj.gov','https://burlingtoncountynj.gov/490/Bid-Solicitations',
  'County board only. Burlington lists formal bids and RFPs on Ion Wave.']],
 ['cocapemaycountynj',['NJ','www.capemaycountynj.gov','https://capemaycountynj.gov/1072/Bids-and-RFPs',
  'County board only. Cape May directs bidders to its Purchasing Portal.']],
 ['uswebbcountytx',['TX','www.webbcountytx.gov','https://legacy.webbcountytx.gov/PurchasingAgent/',
  'County board only. Webb lists current bids and proposals on eBid through Ion Wave.']],
 ['cocecilcountymd',['MD','www.cecilcountymd.gov','https://www.cecilcountymd.gov/269/Procurement',
  'County board only. Cecil uses OpenGov for electronic solicitations.']],
 ['city47',['MD','www.wicomicocounty.org','https://www.wicomicocounty.org/433/New-Bidders-and-New-Vendors',
  'County board only. Wicomico posts electronic bids on OpenGov.']],
 ['usgtcountymi',['MI','www.gtcountymi.gov','https://www.gtcountymi.gov/169/Bid-Opportunities',
  'County board only. Grand Traverse posts opportunities on MITN.']],
 ['usclaycountymo',['MO','www.claycountymo.gov','https://claycountymo.gov/365/Bid-Opportunities',
  'County board only. Clay also lists solicitation PDFs on its Bid Opportunities page.']],
 ['uscomalcounty',['TX','www.comalcounty.gov','https://www.comalcounty.gov/182/Purchasing',
  'County board only. Comal directs bidders to the Texas Purchasing Group on BidNet Direct.']],
 ['cowaynecountyny',['NY','www.waynecountyny.gov','https://www.waynecountyny.gov/745/Purchasing',
  'County board only. Wayne moved solicitations to OpenGov in January 2026.']],
 ['city13',['VA','www.roanokecountyva.gov','https://www.roanokecountyva.gov/85/Purchasing',
  'Past county bids through 2024 only. Roanoke County directs bidders to eVA for current sealed bids.']],
 ['conassaucountyny',['NY','www.nassaucountyny.gov','https://www.nassaucountyny.gov/1884/Purchasing',
  'County board only. Nassau maintains separate formal and informal solicitation boards for information only. Use the vendor portal for originals.']],
 ['city108',['PA','www.yorkcountypa.gov','https://www.yorkcountypa.gov/370/Purchasing',
  'County board only. York County accepts bids and RFPs through PennBid.']],
 ['usblounttn',['TN','www.blounttn.gov','https://www.blounttn.gov/165/Purchasing',
  'County board only. Blount County lists its current bid calendar on Ion Wave, sampled separately.']],
 ['uscolumbiacountyga',['GA','www.columbiacountyga.gov','https://www.columbiacountyga.gov/309/Bid-Contracting-Opportunities',
  'County board only. Columbia lists current ITBs, RFPs and RFQs on Bonfire.']],
 ['uscampbellcountyva',['VA','www.campbellcountyva.gov','https://www.campbellcountyva.gov/268/Bids-and-RFPs',
  'County board only. Campbell also directs vendors to eVA for bid notices.']],
 ['cogtcountysc',['SC','www.gtcountysc.gov','https://www.gtcountysc.gov/172/Purchasing',
  'County board only. Georgetown moved current bid opportunities to BidNet Direct in November 2025.']],
 ['colancastercountysc',['SC','www.lancastercountysc.gov','https://www.lancastercountysc.gov/391/Open-Solicitations',
  'County board only. Lancaster advises checking both OpenGov and Workday Strategic Sourcing during its transition.']],
 ['coectorcountytx',['TX','www.ectorcountytx.gov','https://www.ectorcountytx.gov/338/Purchasing',
  'County board only. Ector publishes solicitations on OpenGov.']],
 ['uselliscountytx',['TX','www.elliscountytx.gov','https://www.elliscountytx.gov/102/Purchasing',
  'County board only. Ellis County uses Ion Wave for electronic bids, sampled separately.']]
])

// A second copy of formal notices or an online response system is
// useful to reviewers. Neither proves a gap in the posting feed.
const guidance=new Map([
 ['city10',['VA','www.spotsylvania.va.us','https://www.spotsylvania.va.us/368/Bidders-List',
  'Spotsylvania also advertises formal IFBs and RFPs on eVA.']],
 ['city11',['VA','www.loudoun.gov','https://www.loudoun.gov/929/Current-Solicitations',
  'Loudoun uses Oracle iSupplier for online bidding. Check the county posting for addenda.']]
])

export function countyChannel(b){
 const entry=channels.get(b.key)??guidance.get(b.key)
 if(!entry||b.format!=='civic')return
 const [state,host,scopeSource,officeScope]=entry
 if(b.state!==state||b.url!=='https://'+host+'/bids.aspx')return
 return channels.has(b.key)?{limited:true,scopeSource,officeScope}:{scopeSource,officeScope}
}

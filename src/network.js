import {stateFeeds} from './state-sources.js'
import {websIssue} from '../public/webs.js'
import {franklinCode} from './franklin-ky.js'
import {websBoard,WebsLayout,websReason,ArizonaLayout,azReason} from './state-adapters.js'
import openings from './issuer-openings.json' with {type:'json'}
import parks from './park-bids.json' with {type:'json'}
import wave from './county-wave.json' with {type:'json'}
import {pageEvidence} from './county-pages.js'
import paired from './paired-counties.json' with {type:'json'}
import campusTables from './campus-tables.json' with {type:'json'}
import uk from './uky-board.json' with {type:'json'}
import campusBoards from './campus-boards.json' with {type:'json'}
import deadlineBoards from './deadline-boards.json' with {type:'json'}
import {openCode,OpenLayout,openReason} from './county-open.js'
import {westchesterCode,WestchesterLayout,westchesterReason} from './westchester.js'
import {sedgwickCode,SedgwickLayout,sedgwickReason} from './sedgwick-ks.js'
import {summitOhioCode,SummitOhioLayout,summitOhioReason} from './summit-oh.js'
import {clarkCode,ClarkLayout,clarkReason} from './clark-wa.js'
import {skagitCode,SkagitLayout,skagitReason} from './skagit.js'
import {cumberlandCode,CumberlandLayout,rssReason} from './cumberland-nj.js'
import {countyChannel} from './county-channels.js'
import {esbdDisputes,esbdKey,esbdTime,esbdPosting,esbdLink} from '../public/esbd-dates.js'
import {metroBoard} from './city-record.js'
import {advertised} from './sd-lettings.js'
import {sampleOcean} from './ocean.js'
import {IonLayout,ionReason,countyIonCode,leeGrid,washGrid,washReason,directGrid,checkedLanding,checkTarget} from './county-ion.js'
import {currentRegister} from './current-register.js'
export {currentRegister}
import {indexVersions,indexOccurrence,collapseIndex} from './index-versions.js'
import {bonfireDetail,postingId,statusAlert,marylandSubject,listingIdentity,secondaryKey,currentIndexRows} from '../public/notice-key.js'
import stateBoards from './state-boards.json' with {type:'json'}
import countyBoards from './county-boards.json' with {type:'json'}
import {listingBody,cooldown,paused,boardHealth,hostGate,hostFailure} from './feed-health.js'
import platforms from './platform-pages.json' with {type:'json'}
import platformSeed from './platform-seed.json' with {type:'json'}
import baseline from './dir-seed.json' with {type:'json'}
import additions from './expansion-seed.json' with {type:'json'}
import expansion from './expansion.json' with {type:'json'}
import {register,listingTitle,revalidatedTexasRows,registerSecondary,secondaryView,validPackedHistory,ArchiveUnavailable,warningLists,warningReserve} from './register.js'
import {eastern} from './markets.js'
import inventory from './boards-start.json' with {type:'json'}
import {parseBoard,CivicLayout,civicReason} from './boards.js'
import {retain,bonfireReusable,keepBonfireStatus,keepWashingtonStatus,aliasCut,retiredAlias} from './backlog.js'
import {snapshot} from './pipeline.js'
import {noticeChanges} from './review.js'

const pageSeeds=Object.fromEntries(wave.boards.filter(b=>b.format==='countyPage').map(b=>[b.key,{checked:b.checked,rows:[],omitted:0}]))
export const boardSeed={...openings.seed,...pageSeeds,...wave.seed,...paired.seed,...baseline,...additions,...platformSeed,...countyBoards.seed,...stateBoards.seed,...deadlineBoards.seed,...campusBoards.seed,...campusTables.seed,[parks.board.key]:parks.seed,[uk.board.key]:uk.seed}

// Keep the original object keys and schedules. Bound I/O per object and serialize shared hosts.
export async function runBatch(jobs,task,width=4){
 const hosts=new Map()
 for(const job of jobs){
  const host=job.format==='bonfire'?'bonfirehub.com':new URL(job.url).hostname
  if(!hosts.has(host))hosts.set(host,[])
  hosts.get(host).push(job)
 }
 const pending=hosts.values(),errors=[]
 async function consume(){
  for(const group of pending)for(const job of group){
   try{await task(job)}catch(e){errors.push(e)}
  }
 }
 await Promise.all(Array.from({length:Math.min(width,hosts.size)},consume))
 if(errors.length)throw new AggregateError(errors,'Board batch incomplete')
}
export const shards=26
const hour=3600000
const stateRecovery=(b,prior)=>b.shard===21&&b.format==='bonfire'&&b.key==='bfutah'&&
 b.state==='UT'&&prior?.failure==='host cooldown'&&!prior.manualHold
export const dueAt=(b,tick)=>b.slot%(b.every||8)===tick%(b.every||8)
// Spread the Texas page sample across all slots so it never hits one host with a burst.
const standard=inventory.slice(0,182).map(scopedBoard)
const tx=standard.filter(b=>b.format==='tx')
const others=standard.filter(b=>b.format!=='tx')
const ordered=[]
while(tx.length||others.length){
 ordered.push(...tx.splice(0,1),...others.splice(0,8))
}
export const slots=ordered.map((b,i)=>({...b,shard:i%12,slot:Math.floor(i/12)}))
// Requalify an existing ambiguous city/county label in place. Require a
// fresh county-specific parse before any prior success can count as current.
function scopedBoard(b){
 const channel=countyChannel(b)
 if(channel)return {...b,...channel}
 if(b.key!=='cobarnwellcountysc'||b.url!=='https://www.barnwellcountysc.gov/bids.aspx'||
    b.state!=='SC'||b.format!=='civic')return b
 return {...b,name:'Barnwell County, SC',fips:'45011',limited:true,
  referral:'https://www.barnwellcountysc.gov/',
  sourceHash:'90daec663aa779ec05b7e51a2bb83d95492566573af963e467353cae48d62376',
  archiveProof:{id:'6',date:'2026-08-07',sha256:'181cf343be604b02c48d4934fa9b6e6f37412c17966741594c39c01b7edd2cec'}}
}
const extra=inventory.slice(182).map(scopedBoard)
extra.forEach((b,i)=>slots.push({...b,shard:12+Math.floor(i/8)%8,slot:i%8+8*Math.floor(i/64)}))
// Pair low-yield index queries in alternate cycles. Each odd hour then
// has one slot for a different regional index. Do not move stored keys.
const alternating=new Map([['gc11',1],['gc20',9],['gc13',3],['gc129',11],['gc9',7],['gc29',15],
 // Two national searches share hour 4 to admit UK Purchasing.
 ['gc14',4],['gc156',12],
 // Zero current product matches in these two national searches. Pair
 // each with one campus at its existing phase, with no extra requests.
 ['gc15',5],['gc26',13],
 // Empty national queries keep their latest phase. Use the opposite
 // phase on a separate shard to preserve index outage ordering.
 ['gc8',6],['gc18',8],
 // Retain the last observed phase of three empty national searches.
 // Wright State, Indiana University and USAO use the opposite phases.
 ['gc101',9],['gc110',13],['gc135',7],
 // Empty active national results. Retain their most recent phases and
 // alternate with issuer listings in Idaho, Connecticut and Mississippi.
 ['gc124',9],['gc241',10],['gc242',11],
 // Both queries returned only routes also found in other 8h searches.
 // Alternate with Southern Miss and Kent State on the opposite phases.
 ['gc122',15],['gc137',0],
 // Retain the overlapping disposables and giveaways searches on their
 // last observed phases. Use opposite phases for two Illinois buyers.
 ['gc12',10],['gc5',12],
 // Giveaway and paper towel routes all repeated on other searches.
 // Alternate with Arkansas campus boards on the same shard.
 ['gc204',14],['gc249',12],
 // Personal care had no active rows. The can liner notice also
 // appears in gc220. Alternate both searches with opening notices.
 ['gc228',15],['gc123',0],
 // Bags covers all active totes and bags-for routes. Keep the broad
 // query at 8h and alternate the two narrower searches with Idaho.
 ['gc112',14],['gc305',15],
 // All observed embroidery and cafeteria supply entries also appeared
 // on other searches. Keep their phases opposite two municipal boards.
 ['gc210',0],['gc126',2],
 // All active matches on these searches also appear under promotional,
 // apparel or athletic equipment. Alternate with two public campuses.
 ['gc22',2],['gc143',3],
 // Current product matches on these indexes have direct listings
 // at St Charles County and TxDOT. Retain both searches every 16h.
 ['gc17',7],['gc100',8],
 // Alternate the awards query with East Side Union's district board.
 ['gc216',5],
 // Keep the yoga search at its last phase. Both current hits refer
 // to one event. Use its other phase for Jacksonville State.
 ['gc297',5],
 // Each matched athletics notice also appeared in other index searches.
 // Keep its last phase and use the opposite phase for SWBNO.
 ['gc142',10],
 // All current paper products hits also appear in other searches.
 // Keep the last search phase and alternate with Providence.
 ['gc133',6],
 // The current gloves result is also on Loudoun's own board. Alternate
 // the national search with St. Mary's district purchasing page.
 ['gc16',6],
 // Towel matches also appear in gc249, Texas or PSTA. Retain the last
 // index phase and alternate it with Waubonsee's issuer listing.
 ['gc23',11],
 // Two of three footwear listings also appeared in apparel. Keep the
 // last footwear phase and use the other for CWI's public RFPs.
 ['gc151',12],
 // Keep the existing decal search phase. Two active hits also have
 // issuer boards and a third appears in gc156. Alternate with MATA.
 ['gc27',14],
 // Both active plastic hits also appeared on NYSCR or Campbell's board.
 // Keep the latest search phase and give the other to Louisville.
 ['gc220',1],
 // Two bedding results are versions of one purchase. Retain the last
 // index phase and alternate it with Boise housing authority notices.
 ['gc148',2]])
slots.push(...expansion.map(scopedBoard),...platforms.map(b=>b.key==='syndication'?{...b,every:2}:alternating.has(b.key)?{...b,slot:alternating.get(b.key),every:16}:b),...countyBoards.boards.map(scopedBoard),...stateBoards.boards,...deadlineBoards.boards,...campusBoards.boards,uk.board,...campusTables.boards,parks.board,...openings.boards)
// Bowie was empty at admission and Jan 2 03:47 UTC. Alternate
// with Merrimack without increasing requests on the shard.
{
 const city=slots.find(b=>b.key==='city37'),buyer=slots.find(b=>b.key==='merrimacknh')
 if(city.shard!==8||city.slot!==11||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==8||buyer.slot!==11||buyer.every!==16)throw Error('Review Merrimack rotation')
 city.slot=3
 city.every=16
}
// Alternate the two empty Colorado grids (Jan 2 01:47 UTC) with
// direct buyers. Preserve their previous phase and hourly shard costs.
for(const [cityKey,key,shard] of [['city253','county26085',2],['city261','enfieldnh',5]]){
 const city=slots.find(b=>b.key===cityKey),buyer=slots.find(b=>b.key===key)
 if(city.shard!==shard||city.slot!==9||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==shard||buyer.slot!==9||buyer.every!==16)throw Error('Review local RFP rotation')
 city.slot=1
 city.every=16
}
// Garland was empty on admission and Jan 2 00:47 UTC. Preserve that
// visit and use the other phase for Derry's district purchasing page.
{
 const city=slots.find(b=>b.key==='city229'),buyer=slots.find(b=>b.key==='derrynh')
 if(city.shard!==1||city.slot!==8||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==1||buyer.slot!==8||buyer.every!==16)throw Error('Review Derry rotation')
 city.slot=0
 city.every=16
}
// Peoria was empty on admission and Jan 1 23:47 UTC. Keep that
// phase, assigning the other visit to Newton's engineering notices.
{
 const city=slots.find(b=>b.key==='city185'),buyer=slots.find(b=>b.key==='newtonks')
 if(city.shard!==0||city.slot!==7||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==0||buyer.slot!==7||buyer.every!==16)throw Error('Review Newton rotation')
 city.slot=15
 city.every=16
}
// Green Bay had no rows at admission or Jan 1 22:47 UTC.
// Keep that visit and alternate it with Randolph schools.
{
 const city=slots.find(b=>b.key==='city177'),buyer=slots.find(b=>b.key==='randwv')
 if(city.shard!==10||city.slot!==6||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==10||buyer.slot!==6||buyer.every!==16)throw Error('Review Randolph rotation')
 city.slot=14
 city.every=16
}
// Savannah was empty on admission and Jan 1 21:47 UTC. Retain its
// last phase and use the opposite one for Fond du Lac.
{
 const city=slots.find(b=>b.key==='city76'),buyer=slots.find(b=>b.key==='fdlwi')
 if(city.shard!==4||city.slot!==13||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==4||buyer.slot!==5||buyer.every!==16)throw Error('Review Fond du Lac rotation')
 city.every=16
}
// Summerville was empty at admission and Jan 1 21:47 UTC. Keep
// that phase and alternate it with the Leavenworth County grid.
{
 const city=slots.find(b=>b.key==='city70'),buyer=slots.find(b=>b.key==='county20103')
 if(city.shard!==2||city.slot!==13||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==2||buyer.slot!==5||buyer.every!==16)throw Error('Review Leavenworth rotation')
 city.every=16
}
// Burlington had no rows at admission or Jan 1 20:47 UTC.
// Preserve that phase and use the alternate check for Dover.
{
 const city=slots.find(b=>b.key==='city58'),buyer=slots.find(b=>b.key==='dovernh')
 if(city.shard!==8||city.slot!==12||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==8||buyer.slot!==4||buyer.every!==16)throw Error('Review Dover rotation')
 city.every=16
}
// Preserve Concord, Napa and Palmdale's empty Jan 1 19:47 UTC checks on
// their existing phase. Share the opposite phase with local buyers.
for(const [key,next,shard] of [['city314','cassmi',0],['city316','ucaar',1],['city324','ctdot',4]]){
 const city=slots.find(b=>b.key===key),buyer=slots.find(b=>b.key===next)
 if(city.shard!==shard||city.slot!==11||city.every||city.format!=='civic'||city.read!==0||
    buyer.shard!==shard||buyer.slot!==3||buyer.every!==16)throw Error('Review issuer rotation')
 city.every=16
}
// Frisco had no notices at admission or on Jan 1 at 16:47 UTC.
// Keep its last phase. OMU uses the other half on the same shard.
{
 const city=slots.find(b=>b.key==='city227'),utility=slots.find(b=>b.key==='omuky')
 if(city.shard!==0||city.slot!==8||city.every||city.format!=='civic'||city.read!==0||
    utility.shard!==0||utility.slot!==0||utility.every!==16)throw Error('Review OMU rotation')
 city.every=16
}
// Keep Hingham's last phase (Jan 1 18:47 UTC). Both its
// admission and the latest unheld check showed zero live listings.
{
 const town=slots.find(b=>b.key==='ushinghamma'),co=slots.find(b=>b.key==='county08031')
 if(town.shard!==18||town.slot!==2||town.every||town.format!=='civic'||town.read!==0||
    co.shard!==18||co.slot!==2||co.every!==16)throw Error('Review Denver rotation')
 town.slot+=8
 town.every=16
}
// Bothell was empty at admission and Jan 1 18:47 UTC. Retain
// that phase and put Henderson schools on the alternate visit.
{
 const city=slots.find(b=>b.key==='city298'),school=slots.find(b=>b.key==='hcsky')
 if(city.shard!==4||city.slot!==10||city.every||city.format!=='civic'||city.read!==0||
    school.shard!==4||school.slot!==2||school.every!==16)throw Error('Review Henderson rotation')
 city.every=16
}
// Pocatello was empty at admission and Jan 1 17:47 UTC. Keep that
// phase and alternate it with the Overland Park purchasing calendar.
{
 const city=slots.find(b=>b.key==='city274'),ks=slots.find(b=>b.key==='opks')
 if(city.shard!==7||city.slot!==9||city.every||city.format!=='civic'||city.read!==0||
    ks.shard!==7||ks.slot!==1||ks.every!==16)throw Error('Review Kansas rotation')
 city.every=16
}
// Empty municipal boards retain their latest phases. Alternate
// with active issuers on the same shards without any extra requests.
for(const [prior,next] of [['uslincolnri','epri'],['usnewarkde','pwdme'],['uscityofwasilla','uwprojects'],['usmilfordde','berkeleyca'],['uslmpd','county21037'],['usosagecityks','topekametro'],['board23','okdot'],['usbillerica','worcesterma'],['uscapitolheightsmd','county24510'],['usgreenacresfl','tntech'],['board29','meridianmi'],['board3','hutchks'],['board9','fargond'],['city103','sandpoint'],['uslighthousepointfl','miamibeach'],['uspinetoplakesideaz','wlu']]){
 const original=slots.find(b=>b.key===prior),alternate=slots.find(b=>b.key===next)
 if(original.shard!==alternate.shard||original.slot+8!==alternate.slot||
    original.every||alternate.every!==16)throw Error('Review municipal rotation')
 original.every=16
}
// Two requests share the two empty municipal phases on shard 10.
// Keep both towns on their last successful phase (Jan 1, 13:47 UTC).
{
 const sd=slots.find(b=>b.key==='sddot')
 if(sd.shard!==10||sd.slot!==13||sd.every!==16||sd.format!=='sdLettings')throw Error('Review SDDOT rotation')
 for(const key of ['ussantapaula','ushardeevillesc']){
  const town=slots.find(b=>b.key===key)
  if(town.shard!==10||town.slot!==5||town.every||town.read!==0||town.format!=='civic')throw Error('Review SDDOT capacity')
  town.every=16
 }
}
// Brentwood was empty at baseline and Jan 1 07:47 UTC.
// Retain that phase. The other half goes to the school district.
{
 const town=slots.find(b=>b.key==='usbrentwoodmd'),district=slots.find(b=>b.key==='hcpsmd')
 if(town.shard!==18||town.slot!==7||town.every||town.format!=='civic'||town.read!==0||
    district.shard!==18||district.slot!==7||district.every!==16)throw Error('Review Harford school rotation')
 Object.assign(town,{every:16,slot:15})
}
// Lake City was empty at baseline and Jan 1 06:47 UTC.
// Keep that phase and use the other half for Wichita Purchasing.
{
 const city=slots.find(b=>b.key==='uslakecitysc'),ks=slots.find(b=>b.key==='wichitaks')
 if(city.shard!==10||city.slot!==6||city.every||city.read!==0||city.format!=='civic'||
    ks.shard!==10||ks.slot!==6||ks.every!==16)throw Error('Review Wichita allocation')
 Object.assign(city,{every:16,slot:14})
}
// Cottonwood and Johnston were empty at baseline and Jan 1 05:47 UTC.
// Keep both municipal boards on shard 9, sharing one of the two slots.
for(const [key,phase] of [['uscottonwoodaz',5],['usjohnstonri',13]]){
 const city=slots.find(b=>b.key===key)
 if(city.shard!==9||city.slot!==5||city.every||city.format!=='civic'||city.read!==0)throw Error('Review DSB rotation')
 Object.assign(city,{every:16,slot:phase})
}
// Clear Lake Shores was empty at baseline and Jan 1 04:47 UTC.
{
 const city=slots.find(b=>b.key==='usclearlakeshorestx'),resa=slots.find(b=>b.key==='wresa')
 if(city.shard!==12||city.slot!==4||city.every||city.read!==0||city.format!=='civic'||
    resa.shard!==12||resa.slot!==4||resa.every!==16)throw Error('Review RESA allocation')
 Object.assign(city,{every:16,slot:12})
}
// Verona was empty at baseline and Jan 1 04:47 UTC. Preserve that
// phase and use the opposite phase for the UNC multi-campus board.
{
 const city=slots.find(b=>b.key==='usveronawi'),unc=slots.find(b=>b.key==='uncsystem')
 if(city.shard!==18||city.slot!==4||city.every||city.read!==0||city.format!=='civic'||
    unc.shard!==18||unc.slot!==4||unc.every!==16)throw Error('Review UNC allocation')
 Object.assign(city,{every:16,slot:12})
}
// Millington was empty at baseline and on its last phase 8 check.
// Alternate with Franklin County's official notices on the same shard.
{
 const city=slots.find(x=>x.key==='board12'),county=slots.find(x=>x.key==='county21073')
 if(city.shard!==5||city.slot!==0||city.every||city.format!=='civic'||county.shard!==5||
    county.slot!==0||county.every!==16)throw Error('Review Franklin rotation')
 Object.assign(city,{every:16,slot:8})
}
// Two pairs of empty municipal boards (baseline and Jan 1 03:47 UTC)
// alternate on their original shards. Reserve one visit per bulletin
// without changing any other host's budget or retry schedule.
for(const [shard,first,second] of [[9,'usgustavusak','uscumberlandri'],[10,'usdiamondbarca','uswoonsocketri']]){
 for(const [key,slot] of [[first,3],[second,11]]){
  const city=slots.find(x=>x.key===key)
  if(city.shard!==shard||city.slot!==3||city.every||city.format!=='civic'||city.read!==0)throw Error('Review public works rotation')
  Object.assign(city,{every:16,slot})
 }
}
// Westminster and Mitchell were empty at baseline and at the last
// refresh. Keep both on their original shard and alternate checks.
for(const [key,phase] of [['uswestminsterco',2],['uscityofmitchellsd',10]]){
 const city=slots.find(x=>x.key===key)
 if(city.shard!==11||city.slot!==2||city.every||city.format!=='civic'||city.read!==0)throw Error('Review DPW allocation')
 Object.assign(city,{every:16,slot:phase})
}
// Both cities were empty at baseline and on the last scheduled check.
// Alternate their phases on the same shard for the Missouri OA register.
for(const [key,phase] of [['board21',1],['uspriorlakemn',9]]){
 const city=slots.find(x=>x.key===key)
 if(city.shard!==3||city.slot!==1||city.every||city.format!=='civic')throw Error('Review Missouri allocation')
 Object.assign(city,{every:16,slot:phase})
}
// Albertville had no listings at baseline or on the last phase 9
// observation. Keep that phase and use phase 1 for city supply bids.
{
 const prior=slots.find(b=>b.key==='board22'),next=slots.find(b=>b.key==='county29510')
 if(prior.shard!==4||prior.slot!==1||prior.format!=='civic'||prior.every||
    next.shard!==4||next.slot!==1||next.every!==16)throw Error('Review St. Louis rotation')
 Object.assign(prior,{every:16,slot:9})
}
// Stillwater and Middletown were empty at baseline and last check.
// Keep both shard assignments and spend the released slot on DFA.
for(const [key,phase] of [['city219',7],['usmiddletownri',15]]){
 const city=slots.find(x=>x.key===key)
 if(city.shard!==9||city.slot!==7||city.every||city.format!=='civic')throw Error('Review DFA allocation')
 Object.assign(city,{every:16,slot:phase})
}
// The statewide DPP register takes one full eight-hour slot. Two
// previously empty city boards alternate on their original shard.
for(const [key,phase] of [['uselmonteca',4],['uschapinsc',12]]){
 const city=slots.find(x=>x.key===key)
 if(city.shard!==10||city.slot!==4||city.every||city.format!=='civic')throw Error('Review DPP allocation')
 Object.assign(city,{every:16,slot:phase})
}
// Pair campus boards across alternating eight-hour cycles on the same
// JAGGAER shard. State, county and city feeds retain their original slots.
const pairedCampuses=new Set(['jgVATech','jgTAMU','jgUTSA','jgClemson','jgUND','jgGIT','jgCoastalCarolina'])
for(const b of slots)if(pairedCampuses.has(b.key)){
 b.slot%=8
 b.every=16
}
// Alternate only verified empty boards. Preserve shard ownership and
// the original eight-hour phase so no tick gains an extra request.
for(const batch of [paired,wave])for(const {key,partner,slot,every} of batch.pairs){
 const prior=slots.find(b=>b.key===key),next=batch.boards.find(b=>b.key===partner)
 if(!prior||!next||prior.every||prior.slot%8!==slot||prior.shard!==next.shard||
  every!==16||next.every!==16||next.slot!==slot+8||slots.some(b=>b.key===partner))throw Error('Review county pairing')
 Object.assign(prior,{slot,every})
 slots.push(next)
}
export const campusFeeds=slots.filter(b=>b.format==='uwProjects'||b.format==='campusTable'||b.key==='jsual'||b.key==='marshall'||b.key==='westfield'||b.key===uk.board.key||b.campusOrg||pairedCampuses.has(b.key)||b.key==='bfucf')
export function address(b,at){
 if(!['scmore','nywide'].includes(b.format))return b.url
 const date=eastern(at).slice(0,10)
 if(b.format==='scmore')return 'https://scbo.sc.gov/online-edition?c='+b.key.slice(2)+'-'+date
 if(b.format==='nywide')return b.url.replaceAll('2026-12-19',date)
 return b.url
}
// A redirect can indicate an access gate or a listing move. Do not follow
// it or retain the target, query, credentials or any other header values.
function redirectScope(url,res){
 const location=res.headers.get('location')
 if(!location)return 'absent'
 try{
  const target=new URL(location,url)
  if(target.protocol!=='https:'||target.username||target.password)return 'invalid'
  return target.origin===new URL(url).origin?'same origin':'other origin'
 }catch{return 'invalid'}
}
const validTag=tag=>typeof tag==='string'&&/^(?:W\/)?"[!#-~]{1,160}"$/.test(tag)
function canRevalidate(prev,at){
 return validTag(prev?.etag)&&!prev.failure&&!prev.manualHold&&prev.checked===prev.attempted&&
  Date.parse(prev.downloaded)<=Date.parse(prev.checked)&&Date.parse(prev.checked)<=Date.parse(at)&&
  Date.parse(at)-Date.parse(prev.downloaded)<24*hour
}
// A 304 verifies the original response, not another page's archive.
// Bind the active rows independently of order and retained removal history.
// Keep the witness on the board side of the atomic write. Retained
// removals and register order cannot change what a 304 confirms.
export async function texasRegisterHash(key,archive){
 const rows=archive.rows.filter(r=>r[6]==='').map(r=>JSON.stringify(r)).sort()
 const bytes=new TextEncoder().encode(JSON.stringify(['esbd-register-v1',key,archive.checked,rows]))
 const digest=await crypto.subtle.digest('SHA-256',bytes)
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
// Directory proofs and recovery stamps are added after refresh, including
// on conditional reads. Reclaim diagnostic history before dropping a
// witness. Never remove the latest live, absent or legacy alert here.
function texasFits(next,reserve=0){
 const fits=()=>new TextEncoder().encode(JSON.stringify(next)).length+reserve<=115000
 if(fits())return true
 next.changes=texasChanges(next,next.changes||[],0)
 if(fits())return true
 // Rotation history is diagnostic. Do not let it evict current links
 // or their receipt stamps, including on the first paired 304.
 for(const field of ['previousListed','priorSample']){
  if(!Object.hasOwn(next,field))continue
  delete next[field]
  if(fits())return true
 }
 // A full download next time is safer than forgetting a return.
 // Keep unchanged: it describes this read, independent of the next.
 delete next.etag
 delete next.downloaded
 return fits()
}
// Last resort for a full page. Strip only the literal shared prefix
// from already witnessed links. Never derive a URL from an item, code
// or another page. Restore before pairing, reconciliation or export.
const esbdPrefix='https://www.txsmartbuy.gov/esbd/'
const agencyPrefix='Texas agency '
function packTexas(page){
 if(!hasLinks(page)||!page.listingLinks.every(link=>!link||link.startsWith(esbdPrefix)))return
 const {listingLinks,...data}=page
 data.esbdPaths=listingLinks.map(link=>link?link.slice(esbdPrefix.length):null)
 if(new TextEncoder().encode(JSON.stringify(data)).length<=115000)return data
 // A full repair can have room for the paths but lose every clock
 // and return stamp. Share the literal compact triples with failures.
 // Live rows must stay independent of fitted items: an edited item
 // cannot change the identity behind a stored time or recovery mask.
 if(!page.failure&&(!identifiedPage(page)||!page.registerSha256))return
 // A cooldown or a second diagnostic may exceed the reserve even
 // after prefix packing. Reuse exact identity/date triples within
 // this same failed snapshot. Links remain literal, even for fits.
 if(identifiedPage(page)){
  const triples=new Map(page.failure?page.items.map((r,i)=>[JSON.stringify([r.id,r.buyer,r.due||'']),i]):[])
  data.heldRows=page.listingKeys.map(([id,buyer],i)=>{
   const row=[id,buyer,page.listingDays[i]]
   return triples.get(JSON.stringify(row))??row
  })
  delete data.listingKeys
  delete data.listingDays
  // A mostly non-fit page has few item references. Remove only
  // verified literal prefixes and fixed date punctuation. Preserve
  // leading zeroes, undated notices, row order and all path bytes.
  if((!page.failure||new TextEncoder().encode(JSON.stringify(data)).length>115000)&&
     data.heldRows.every(row=>!Array.isArray(row)||row[1].startsWith(agencyPrefix)&&
      row[1].length>agencyPrefix.length&&(!row[2]||/^20\d\d-\d\d-\d\d$/.test(row[2])))){
   data.agencyRows=data.heldRows.map(row=>Array.isArray(row)?
    [row[0],row[1].slice(agencyPrefix.length),row[2].slice(2).replaceAll('-','')]:row)
   delete data.heldRows
  }
 }
 if(!page.failure&&!data.agencyRows)return
 const fits=()=>new TextEncoder().encode(JSON.stringify(data)).length<=115000
 // A sparse page may have too few repeated triples to pay for a
 // server hold. Keep literal HHmm values, including midnight, and a
 // distinct placeholder for unknowns. Use no other row as a clock.
 if(!fits()&&hasClocks(page)){
  const times=page.listingClocks.map(v=>v.replace(':',''))
  const fixed=times.map(v=>v||'----').join('')
  // A single midnight among unknowns should not cost four bytes for
  // every unknown. The mask and values belong to this exact row order.
  const sparse=times.map(v=>v?'1':'0').join('')+'|'+times.join('')
  const heldTimes=sparse.length<fixed.length?sparse:fixed
  if(JSON.stringify({heldTimes}).length<JSON.stringify({listingClocks:page.listingClocks}).length){
   data.heldTimes=heldTimes
   delete data.listingClocks
  }
 }
 // Even a three-row response can repeat a long literal path stem.
 // Keep both pieces together. A missing stem cannot look like a
 // complete URL list, and no part comes from another page or an ID.
 if(!fits()&&data.esbdPaths.length>1&&data.esbdPaths.every(Boolean)){
  const paths=data.esbdPaths
  // Distinct roots may share only an ending. Compare exact characters
  // at the same edge. Restore both parts before interpreting the URL.
  const common=offset=>{
   let n=0
   while(n<256){
    const i=offset(n),c=paths[0].at(i)
    if(!c||!/[A-Za-z0-9_~-]/.test(c)||!paths.every(p=>p.at(i)===c))break
    n++
   }
   return n>=32&&n*paths.length<=115000?n:0
  }
  const left=common(n=>n),right=common(n=>-1-n)
  if(left&&left>=right)data.esbdPaths={stem:paths[0].slice(0,left),tails:paths.map(p=>p.slice(left))}
  else if(right)data.esbdPaths={suffix:paths[0].slice(-right),heads:paths.map(p=>p.slice(0,-right))}
  // If neither edge alone suffices, keep both around the literal
  // middle of each path. Never double count overlapping characters.
  if(left&&right&&!fits()&&(left+right)*paths.length<=115000&&
     paths.every(p=>p.length>=left+right)){
   data.esbdPaths={stem:paths[0].slice(0,left),suffix:paths[0].slice(-right),
    middles:paths.map(p=>p.slice(left,-right))}
  }
 }
 if(!page.failure&&!fits())return
 // Prefer the compact failure to expanding every URL again. A hold
 // must always persist, including when no fit triples could be reused.
 return data
}
function expandTexas(page){
 if(!page||!['esbdPaths','heldRows','agencyRows','heldTimes'].some(k=>Object.hasOwn(page,k)))return page
 const {esbdPaths:paths,heldRows,agencyRows,heldTimes,...data}=page
 let esbdPaths=paths
 if(paths&&!Array.isArray(paths)){
  const left=Object.hasOwn(paths,'stem'),right=Object.hasOwn(paths,'suffix')
  const edge=v=>typeof v==='string'&&/^[A-Za-z0-9_~-]{32,256}$/.test(v)
  const parts=left&&right?paths.middles:left?paths.tails:paths.heads
  const stem=left?paths.stem:'',suffix=right?paths.suffix:''
  esbdPaths=(left||right)&&Object.keys(paths).length===(left&&right?3:2)&&
   (!left||edge(stem))&&(!right||edge(suffix))&&
   Array.isArray(parts)&&parts.length===page.read&&parts.length>1&&
   (stem.length+suffix.length)*parts.length<=115000&&parts.every(p=>typeof p==='string')?
   parts.map(p=>stem+p+suffix):null
 }
 const compact=Object.hasOwn(page,'agencyRows')
 if(compact||Object.hasOwn(page,'heldRows')){
  const rows=compact?agencyRows:heldRows
  const live=compact&&page.checked===page.attempted&&/^[a-f0-9]{64}$/.test(page.registerSha256)
  const triples=(page.failure||live)&&!(compact&&Object.hasOwn(page,'heldRows'))&&
   !Object.hasOwn(page,'listingKeys')&&!Object.hasOwn(page,'listingDays')&&
   Array.isArray(rows)&&rows.length===page.read&&rows.map(row=>{
    if(Array.isArray(row)){
     if(!compact)return row
     const [id,agency,date]=row
     if(row.length!==3||typeof agency!=='string'||!agency||typeof date!=='string'||
        date&&!/^\d{6}$/.test(date))return null
     const due=date&&'20'+date.slice(0,2)+'-'+date.slice(2,4)+'-'+date.slice(4)
     return [id,agencyPrefix+agency,due]
    }
    const r=page.failure&&Number.isSafeInteger(row)&&row>=0&&page.items[row]
    return r&&[r.id,r.buyer,r.due||'']
   })
  const valid=Array.isArray(esbdPaths)&&triples&&triples.every(r=>r&&r.length===3&&
   r.every(v=>typeof v==='string')&&r[0]&&r[1]&&(!r[2]||
    /^20\d\d-\d\d-\d\d$/.test(r[2])&&Number.isFinite(Date.parse(r[2]))&&
    new Date(r[2]).toISOString().startsWith(r[2])))
  data.listingKeys=valid?triples.map(([id,buyer])=>[id,buyer]):null
  data.listingDays=valid?triples.map(r=>r[2]):null
 }
 // Reject mixed or malformed projections on the next directory check.
 data.listingLinks=!Object.hasOwn(data,'listingLinks')&&Array.isArray(esbdPaths)&&
  esbdPaths.length===page.read&&esbdPaths.every(path=>path===null||typeof path==='string')?
  esbdPaths.map(path=>path===null?'':esbdPrefix+path):null
 if(Object.hasOwn(page,'heldTimes')){
  const valid=(page.failure||compact)&&identifiedPage(data)&&hasLinks(data)&&
   !Object.hasOwn(page,'listingClocks')&&typeof heldTimes==='string'
  let fixed=valid?heldTimes:''
  if(fixed.includes('|')){
   const [mask,values,...extra]=fixed.split('|')
   const validMask=!extra.length&&mask.length===page.read&&/^[01]+$/.test(mask)&&
    fixed.length<4*page.read&&/^[0-9]+$/.test(values)&&values.length===4*mask.replaceAll('0','').length
   if(!validMask)fixed=''
   else{
    const clocks=values.match(/.{4}/g)
    let i=0
    fixed=mask.replace(/[01]/g,bit=>bit==='1'?clocks[i++]:'----')
   }
  }
  data.listingClocks=fixed.length===4*page.read&&/[0-9]/.test(fixed)&&
   /^(?:----|(?:[01]\d|2[0-3])[0-5]\d)+$/.test(fixed)?
   fixed.match(/.{4}/g).map(v=>v==='----'?'':v.slice(0,2)+':'+v.slice(2)):null
 }
 return data
}
// The directory contains non-fit listings too. Project their dates and links
// into the existing atomic write, aligned to the board's exact identities.
// Never displace listings or prior identity evidence for this diagnostic.
function bindTexasDates(next,archive){
 delete next.listingLinks
 delete next.listingDays
 delete next.listingClocks
 if(archive.omitted!==0||!identifiedPage(next))return
 const days=new Map()
 for(const [id,,buyer,due,href,,removed,,clock] of archive.rows){
  if(removed)continue
  const key=esbdKey(id,buyer)
  if(days.has(key)||typeof due!=='string')return
  days.set(key,{due,href,clock:esbdTime(clock)})
 }
 if(days.size!==next.read)return
 const values=next.listingKeys.map(pair=>days.get(JSON.stringify(pair)))
 if(values.includes(undefined))return
 next.listingDays=values.map(v=>v.due)
 if(!texasFits(next)){delete next.listingDays;return}
 // Do not infer a non-match's detail link from a different page.
 if(values.every(v=>typeof v.href==='string')){
  next.listingLinks=values.map(v=>v.href)
  if(!texasFits(next)&&!packTexas(next))delete next.listingLinks
 }
 // Store only paired observations. A legacy or untimed register
 // does not attest to a closing time. Never evict a route for this.
 if(values.some(v=>v.clock)){
  next.listingClocks=values.map(v=>v.clock)
  if(!texasFits(next)&&!packTexas(next))delete next.listingClocks
 }
}
// A recovered observation belongs to one agency and exact listing URL.
// A replacement route must not inherit another route's return timestamp.
function texasReturns(page){
 if(!hasLinks(page)||['linkedAt','returnAll','returnSome','returned'].filter(k=>Object.hasOwn(page,k)).length!==1)return
 const checked=Date.parse(page.checked)
 const valid=stamp=>{
  if(typeof stamp!=='string')return false
  const ms=Date.parse(stamp)
  return ms>0&&ms<=checked&&new Date(ms).toISOString()===stamp
 }
 if(Object.hasOwn(page,'linkedAt')){
  // At capacity only. Every nonempty link on this snapshot shared
  // one verified recovery. Never interpret it in another page order.
  if(!Number.isSafeInteger(page.linkedAt)||page.linkedAt<=0||!(page.linkedAt<=checked))return
  const stamp=new Date(page.linkedAt).toISOString()
  return page.listingLinks.map(link=>link?stamp:null)
 }
 // Expand each compact form against its own page, never the next
 // response's order. A partial stamp needs an exact positional mask.
 if(valid(page.returnAll)&&page.listingLinks.every(Boolean))
  return page.listingLinks.map(()=>page.returnAll)
 if(Array.isArray(page.returnSome)&&page.returnSome.length===2){
  const [stamp,mask]=page.returnSome
  if(valid(stamp)&&
     typeof mask==='string'&&mask.length===page.read&&/^[01]+$/.test(mask)&&
     page.listingLinks.every((link,i)=>link||mask[i]==='0'))
   return page.listingLinks.map((_,i)=>mask[i]==='1'?stamp:null)
 }
 if(Array.isArray(page.returned)&&page.returned.length===page.read&&
    page.returned.every((stamp,i)=>stamp===null||page.listingLinks[i]&&valid(stamp)))
  return page.returned
}
function bindTexasReturns(next,prev,board){
 if(!prev||!identifiedPage(prev)||!hasLinks(prev)||!hasLinks(next)||
    !prev.attempted)return
 // A missed dispatch can make retained aliases stale without logging
 // a request failure. A subsequent paired 304 is also a recovery.
 const recovered=!liveTexas(boardHealth({...board,...prev},Date.parse(next.checked)))
 const prior=texasReturns(prev)
 if(!recovered&&!prior)return
 const key=(page,i)=>JSON.stringify([page.listingKeys[i],page.listingLinks[i]])
 const old=new Map(prev.listingKeys.map((_,i)=>[key(prev,i),
  recovered?next.checked:prior[i]]))
 const stamps=next.listingKeys.map((_,i)=>next.listingLinks[i]&&old.get(key(next,i))||null)
 if(stamps.some(Boolean)){
  next.returned=stamps
  if(texasFits(next))return
  delete next.returned
  const stamp=stamps.find(Boolean)
  const common=stamps.every(s=>!s||s===stamp)
  const mask=[stamp,stamps.map(s=>s?'1':'0').join('')]
  if(stamps.every(s=>s===stamp)){
   next.returnAll=stamp
   if(texasFits(next))return
   delete next.returnAll
  }else if(common){
   next.returnSome=mask
   if(texasFits(next))return
   delete next.returnSome
  }
  // A short ETag at the byte limit can leave insufficient room even
  // for an ISO stamp after dropping the validator. Store milliseconds
  // only when the existing links are themselves the exact mask.
  const ms=Date.parse(stamp)
  if(ms>0&&ms<=Date.parse(next.checked)&&new Date(ms).toISOString()===stamp&&
     stamps.every((s,i)=>s===(next.listingLinks[i]?stamp:null))){
   next.linkedAt=ms
   if(texasFits(next)||packTexas(next))return
   delete next.linkedAt
  }
  // A full response can fill the last gap or replace just one
  // route. The active links are then no longer the recovery mask.
  const field=common?'returnSome':'returned'
  next[field]=common?mask:stamps
  if(!packTexas(next))delete next[field]
 }
}
// Bind a secondary validator to both halves of its atomic write.
// Hash the packed bytes directly so a temporary decoder outage never
// forces decompression, loss of archived rows or another request.
export async function secondaryHash(board,archive){
 const packed=archive.removedGzip
 if(Object.hasOwn(archive,'removedCount')!==Object.hasOwn(archive,'removedGzip')||
    (Object.hasOwn(archive,'removedGzip')||Object.hasOwn(archive,'removedThrough'))&&!validPackedHistory(archive))return null
 const stamp=packed?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',packed))):null
 // Preserve the v1 witness exactly for legacy and unpacked rows.
 const version=archive.removedThrough?['secondary-v2',archive.removedThrough]:['secondary-v1']
 const raw=new TextEncoder().encode(JSON.stringify([...version,board.checked,board.downloaded,
  board.etag,board.read,board.items,archive.checked,archive.rows,archive.omitted,archive.historyGap,
  archive.removedCount,stamp,...(board.missing?.buyerTimes||board.missing?.aliasNotices?[board.missing]:[])]))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('')
}
// Counted county grids can change the category or closing field on
// one row without changing the count. Bind their board and register
// before allowing a conditional read, including after a recovery.
const countedCivic=b=>b.format==='civic'&&b.countedGrid===true
// Single-page statewide portals that accept HTTP validators. Texas and
// Bonfire have separate proofs, and dynamic or unconditional reads cannot
// use these validators. Always include the reviewed scope and URL.
const stateKeys=new Set(Object.values(stateFeeds).flat())
const conditionalFormats=new Set(['az','bso','in','ne','pa','wa','vt','jaggaer','arosp','nyogs','nyscr'])
const utahGrid=b=>b.key==='bfutah'&&b.format==='bonfire'
const eventCounts=b=>utahGrid(b)||b.format==='ne'||b.format==='vt'||b.format==='pa'||b.format==='bso'||b.format==='jaggaer'||b.format==='az'||b.format==='in'
const eventVersion=b=>b.format==='in'?4:['vt','ne','pa'].includes(b.format)?3:b.format==='az'||b.format==='bso'&&stateKeys.has(b.key)?2:1
const portalPair=b=>utahGrid(b)||stateKeys.has(b.key)&&conditionalFormats.has(b.format)
// The same instant can cover several pages. A validator belongs
// to one URL and both halves of that page, including independent losses
// from the work backlog and the public register. Never expose this seal.
async function listingPairHash(b,board,archive){
 // A legacy 145-character Bonfire title could omit a warning or
 // split a word into one. Only those tenants (or incomplete archives)
 // need fresh bytes on their next scheduled visit.
 const clipped=b.format==='bonfire'&&(archive.omitted!==0||
  archive.rows.some(r=>!r?.[6]&&r?.[1]?.length>=145))
 const scope=portalPair(b)?[...(eventCounts(b)?['state-events-v1',board.eventGrid]:['state-pair-v1']),b.format,b.state,b.name,b.site,b.limited,
  board.filterVersion,board.websDay,board.confirmedUrl,archive.webs,archive.historyGap,
  ...(utahGrid(b)?[b.zone,clipped]:[])]:
  countedCivic(b)?['civic-pair-v1',b.fips,b.name,b.state,board.confirmedUrl]:
  b.format==='bonfire'?[clipped?'bonfire-pair-v2':'bonfire-pair-v1',b.fips,b.name,b.state,board.confirmedUrl]:['index-pair-v1']
 const bytes=new TextEncoder().encode(JSON.stringify([...scope,b.key,b.url,
  board.checked,board.downloaded,board.etag,board.read,board.items,board.missing,board.changes,
  archive.checked,archive.rows,archive.omitted,archive.mdPaths]))
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
// Omission histories expire independently. A full listing can repair
// current rows but cannot recover a title that already aged off the page.
// Keep just the two warning lists in the register reserve, with the proof
// on the board. No extra read, and no projection from one list to the other.
async function warningHash(b,checked,lists){
 const data=JSON.stringify(['index-warnings-v1',b.key,b.url,checked,lists])
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
// A valid compressed backup may be temporarily unreadable. Bind its
// bytes and both original scopes independently so only the damaged
// scope is withheld until the next scheduled recovery. Never block a
// fresh capture on the basis of corrupt or substituted backup bytes.
async function recoveryHash(b,checked,proof,bytes,scopes){
 const digest=await crypto.subtle.digest('SHA-256',bytes)
 return warningHash(b,checked,['packed-v1',proof,Array.from(new Uint8Array(digest)),...scopes])
}
const validSeal=seal=>Array.isArray(seal)&&seal.length===3&&
 seal.every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s))
const pendingRecovery=Error('warning recovery pending')
const scopeHash=(b,checked,list,i)=>warningHash(b,checked,['scope-v1',i,list])
async function verifiedRecovery(b,prior,archive){
 // Even when the original lists are intact, a damaged reserve must
 // not be carried forward by a conditional request.
 const board=Object.hasOwn(prior,'warningRecoverySha')
 if(board===Object.hasOwn(archive,'warningRecoverySha'))return
 const seal=board?prior.warningRecoverySha:archive.warningRecoverySha
 const bytes=archive.indexWarnings
 if(!validSeal(seal)||!prior.warningSha256||!(bytes instanceof Uint8Array)||
    !bytes.length||bytes.length>120000)return
 if(seal[0]===await recoveryHash(b,prior.checked,prior.warningSha256,bytes,seal.slice(1)))return seal
}
async function restoreWarnings(b,prior,archive){
 if(!prior?.warningSha256||!prior.checked||prior.checked!==archive?.checked)return
 const original=[archive.mdPaths||[],prior.missing?.mdGaps||[]]
 if(prior.warningSha256===await warningHash(b,prior.checked,original))return
 const bytes=archive.indexWarnings
 let copy=await warningLists(bytes),pending=false
 if(!copy&&bytes instanceof Uint8Array&&bytes.length<=120000){
  const seal=await verifiedRecovery(b,prior,archive)
  if(!seal)return
  pending=true
  copy=await Promise.all(original.map(async(list,i)=>
   seal[i+1]===await scopeHash(b,prior.checked,list,i)?list:[]))
 }else if(!Array.isArray(copy)||copy.length!==2||!copy.every(Array.isArray)||
    prior.warningSha256!==await warningHash(b,prior.checked,copy))return
 const [paths,gaps]=copy
 const missing={...prior.missing}
 const directory={...archive}
 if(paths.length)directory.mdPaths=structuredClone(paths)
 else delete directory.mdPaths
 if(gaps.length)missing.mdGaps=structuredClone(gaps)
 else delete missing.mdGaps
 return [{...prior,missing},directory,pending]
}
async function saveWarnings(b,board,archive,prior,previous){
 delete board.warningRecoverySha
 delete board.warningSha256
 delete archive.indexWarnings
 delete archive.warningRecoverySha
 const paths=archive.mdPaths||[],gaps=board.missing?.mdGaps||[]
 if(!paths.length&&!gaps.length)return
 const lists=[paths,gaps]
 const proof=await warningHash(b,board.checked,lists)
 const size=value=>new TextEncoder().encode(JSON.stringify(value)).length
 // Never displace original evidence or turn an otherwise successful
 // capture into a capacity failure for the redundant copy.
 if(size({...board,warningSha256:proof})>115000)return
 let copy=await warningReserve(lists,archive)
 // A transient encoder outage need not destroy the only repair copy.
 // Reuse sealed bytes only for the exact same two histories on this
 // page. Recheck the space after the new rows and bind a fresh seal
 // below. No extra storage read, decompression or validator grant.
 if(!copy&&prior?.checked&&prior.checked===previous?.checked&&
    previous.indexWarnings instanceof Uint8Array&&
    size(archive)+previous.indexWarnings.length+128<=120000&&
    prior.warningSha256===await warningHash(b,prior.checked,lists)&&
    await verifiedRecovery(b,prior,previous))copy=previous.indexWarnings
 if(!copy)return
 board.warningSha256=proof
 archive.indexWarnings=copy
 if(copy instanceof Uint8Array){
  const scopes=await Promise.all(lists.map((list,i)=>scopeHash(b,board.checked,list,i)))
  const seal=[await recoveryHash(b,board.checked,proof,copy,scopes),...scopes]
  const sealed={...board,warningRecoverySha:seal}
  const fits=size(sealed)<=115000
  // Budget for the fixed-width listing digest before choosing a side.
  // A 304 can add just enough metadata to move the seal. Reserve
  // space only here, never write a placeholder or renew an old hash.
  if(!fits||board.etag&&size({...sealed,indexPairSha256:'0'.repeat(64)})>115000){
   const {indexWarnings,...rest}=archive
   if(size({...rest,warningRecoverySha:seal})+indexWarnings.length+128<=120000){
    archive.warningRecoverySha=seal
    return
   }
  }
  // If only the board fits, preserve the repair evidence first.
  // The final pair check can still retire an oversized validator.
  if(fits)board.warningRecoverySha=seal
 }
}
// Off-filter status changes can affect an existing decision without
// becoming a product. Only retain sparse, paired directory titles. Do
// not spend space reserved for identity, clocks or recovery evidence.
function texasNotices(page,archive){
 if(!identifiedPage(page)||!hasLinks(page)||archive.omitted!==0)return
 const indexes=new Map(page.listingKeys.map((pair,i)=>[JSON.stringify(pair),i]))
 const rows=[]
 for(const [id,label,buyer,due,href,match,removed] of archive.rows){
  if(removed||match!==0||!statusAlert(label))continue
  const i=indexes.get(esbdKey(id,buyer))
  if(i===undefined||page.listingLinks[i]!==href||page.listingDays[i]!==due)return
  rows.push([i,label])
 }
 if(rows.length)return rows.sort((a,b)=>a[0]-b[0])
}
// Bind the last change of an off-filter warning to its exact buyer,
// solicitation and route. A return to the original title after a hold
// is a new review even when every visible field is identical again.
function statusEpochs(page){
 const stamps=new Map()
 if(!page.statusEpoch)return stamps
 if(!Array.isArray(page.statusEpoch)||!hasLinks(page))return
 for(const row of page.statusEpoch){
  if(!Array.isArray(row)||row.length!==2)return
  const [i,time]=row
  if(!Number.isSafeInteger(i)||i<0||i>=page.read||stamps.has(i)||
     !Number.isSafeInteger(time)||time<=0||!(time<=Date.parse(page.checked)))return
  stamps.set(i,time)
 }
 return stamps
}
// A removed warning is receipt history, never evidence of a live
// listing or a cancellation. Keep it only while the exact removed row
// is still in this page's paired register, including during a 304.
const statusRoute=(id,buyer,href)=>JSON.stringify([[id,buyer],href])
function departures(page,archive){
 const old=new Map()
 if(!Object.hasOwn(page,'statusDepartures'))return old
 if(!Array.isArray(page.statusDepartures))return
 const removed=new Map()
 for(const row of archive.rows){
  if(!Array.isArray(row))return
  const [id,,buyer,,href,,day]=row
  if(day)removed.set(statusRoute(id,buyer,href),day)
 }
 for(const row of page.statusDepartures){
  if(!Array.isArray(row)||row.length!==4)return
  const [id,buyer,href,at]=row,key=statusRoute(id,buyer,href)
  if(old.has(key)||!Number.isSafeInteger(at)||at<=0||!(at<=Date.parse(page.checked))||
     removed.get(key)!==new Date(at).toISOString().slice(0,10))return
  old.set(key,at)
 }
 return old
}
function bindStatusEpochs(next,prior,archive,current){
 if(!hasLinks(next)||!hasLinks(prior)||!prior.registerSha256&&!prior.retainedRegisterSha256)return
 const previous=statusEpochs(prior)
 const lost=departures(prior,archive)
 if(!previous||!lost)return
 const before=new Map(texasNotices(prior,archive))
 const after=new Map(next.listingNotices)
 const key=(page,i)=>JSON.stringify([page.listingKeys[i],page.listingLinks[i]])
 const old=new Map(prior.listingKeys.map((_,i)=>[key(prior,i),i]))
 const stamps=[],gone=[],now=Date.parse(next.checked)
 for(const [id,,buyer,,href,,day] of current.rows){
  if(!day)continue
  const route=statusRoute(id,buyer,href),j=old.get(route)
  const time=lost.get(route)||((before.has(j)||previous.has(j))&&now)
  if(time&&day===new Date(time).toISOString().slice(0,10))gone.push([id,buyer,href,time])
 }
 if(gone.length)next.statusDepartures=gone
 next.listingKeys.forEach((_,i)=>{
  const route=key(next,i),j=old.get(route)
  // Keep the receipt distinct even if a cleared warning returns as
  // an ordinary product. Never restore a hold from a historical title.
  const changed=lost.has(route)||(j!==undefined&&before.get(j)!==after.get(i))
  const time=changed?now:previous.get(j)
  if(time)stamps.push([i,time])
 })
 if(stamps.length)next.statusEpoch=stamps
}
// Split only when the ordinary board cannot hold its sparse warnings.
// One bounded sibling per page in the same atomic write and prefix read.
// Seal the literal packed layout too: indexes cannot follow a reordered
// snapshot even if its order-independent register hash is unchanged.
const statusKey=b=>'board:status:'+b.key
async function statusHash(b,base,evidence){
 const data=JSON.stringify(['esbd-status-v1',b.key,base.checked,base.read,!!base.failure,
  base.listingKeys,base.listingDays,base.listingLinks,base.heldRows,base.agencyRows,
  base.esbdPaths,base.listingClocks,base.heldTimes,evidence.proof,evidence.listingNotices,evidence.statusEpoch,
  ...(evidence.statusDepartures?[evidence.statusDepartures]:[])])
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
async function storeTexas(b,page,writes){
 const fits=value=>new TextEncoder().encode(JSON.stringify(value)).length<=115000
 if(fits(page))return page
 const packed=packTexas(page)
 // Failed pages may have only a best-effort pack above the limit.
 if(packed&&fits(packed))return packed
 const field=page.failure?'retainedRegisterSha256':'registerSha256'
 if((page.listingNotices||page.statusEpoch||page.statusDepartures)&&page[field]){
  const {listingNotices,statusEpoch,statusDepartures,...base}=page
  const compact=fits(base)?base:packTexas(base)
  if(compact){
   const evidence={proof:compact[field],listingNotices,statusEpoch,statusDepartures}
   delete compact[field]
   compact.noticeSha=await statusHash(b,compact,evidence)
   writes[statusKey(b)]=evidence
   return compact
  }
 }
 // Preserve the failure and its cooldown even if diagnostics use reserve.
 if(page.failure)return packed||page
 throw Error('capacity')
}
async function texasSnapshot(b,page,evidence){
 if(!page||!Object.hasOwn(page,'noticeSha'))return expandTexas(page)
 const {noticeSha,...rest}=page
 if(evidence&&!['registerSha256','retainedRegisterSha256','listingNotices','statusEpoch','statusDepartures'].some(k=>Object.hasOwn(rest,k))&&
    noticeSha===await statusHash(b,rest,evidence)){
  rest[rest.failure?'retainedRegisterSha256':'registerSha256']=evidence.proof
  if(evidence.listingNotices)rest.listingNotices=evidence.listingNotices
  if(evidence.statusEpoch)rest.statusEpoch=evidence.statusEpoch
  if(evidence.statusDepartures)rest.statusDepartures=evidence.statusDepartures
 }else{
  delete rest.registerSha256
  delete rest.retainedRegisterSha256
  delete rest.statusEpoch
  delete rest.statusDepartures
  rest.listingNotices=null // a broken pair cannot authorize conditional reuse
 }
 return expandTexas(rest)
}
async function pairedDirectory(b,prior,archive){
 if(!archive||archive.checked!==prior.checked||!Array.isArray(archive.rows))return false
 // A secondary pair can survive several outages. Failed snapshots
 // carry the prior listing for history only, never an HTTP validator.
 if(b.key==='syndication')return !archive.unpaired&&!!archive.failed===!!prior.failure&&
  !!prior.secondarySha256&&prior.secondarySha256===await secondaryHash(prior,archive)
 // A failed Texas read retains the last register for comparison only.
 // Require the original page witness through every failed interval.
 const recovery=b.format==='tx'&&!!prior.failure
 if(recovery?archive.failed!==true||!prior.retainedRegisterSha256:archive.failed)return false
 if(b.format==='gc'){
  if(!prior.indexPairSha256||prior.indexPairSha256!==await listingPairHash(b,prior,archive))return false
  if(Object.hasOwn(prior,'warningRecoverySha')||Object.hasOwn(archive,'warningRecoverySha'))
   return !!await verifiedRecovery(b,prior,archive)
  return true
 }
 if(countedCivic(b))return !!prior.civicPairSha256&&prior.civicPairSha256===await listingPairHash(b,prior,archive)
 // A tenant can reuse a detail for another reference without changing
 // the count. Legacy or mismatched pairs need one regular full read.
 if(b.format==='bonfire'&&!utahGrid(b))return !!prior.bonfirePairSha256&&prior.bonfirePairSha256===await listingPairHash(b,prior,archive)
 if(portalPair(b))return !!prior.portalPairSha256&&prior.portalPairSha256===await listingPairHash(b,prior,archive)
 if(b.format!=='tx')return true
 if(archive.omitted!==0||!identifiedPage(prior)||!statusEpochs(prior)||!departures(prior,archive))return false
 // Older snapshots can lack optional projections. A present projection
 // must match the active register by buyer and code, never by row order.
 const dates=Object.hasOwn(prior,'listingDays'),links=Object.hasOwn(prior,'listingLinks')
 const clocks=Object.hasOwn(prior,'listingClocks')
 if(dates&&!hasDays(prior)||links&&!hasLinks(prior)||clocks&&!hasClocks(prior))return false
 const keys=new Map(prior.listingKeys.map((k,i)=>[JSON.stringify(k),i]))
 const fit=new Map(prior.items.map(item=>[esbdKey(item.id,item.buyer),item]))
 if(keys.size!==prior.read||fit.size!==prior.items.length)return false
 for(const row of archive.rows){
  if(!Array.isArray(row)||typeof row[6]!=='string')return false
  if(row[6]&&(!/^20\d\d-\d\d-\d\d$/.test(row[6])||!Number.isFinite(Date.parse(row[6]))||
     !new Date(row[6]).toISOString().startsWith(row[6])))return false
  if(row[6])continue
  const key=JSON.stringify([row[0],row[2]]),i=keys.get(key)
  if(!keys.delete(key)||dates&&prior.listingDays[i]!==row[3]||
     links&&prior.listingLinks[i]!==row[4]||
     (clocks?prior.listingClocks[i]:'')!==esbdTime(row[8]))return false
  // No 304 can repair an altered screening projection. A legacy
  // directory may omit a URL, but it cannot witness a different one.
  const item=fit.get(key)
  // A changed title can remove a postponement even when the clock,
  // buyer and link are intact. Compare the public projection without
  // accepting a directory-only override or reclassifying legacy rows.
  if(row[5]!==Number(!!item)||item&&(item.kind!=='Solicitation'||
     !Array.isArray(item.groups)||!item.groups.length||typeof item.label!=='string'||
     listingTitle(item.label,item.groups)!==row[1]||(item.due||'')!==row[3]||
     (item.posted||'')!==(row[7]||'')||(item.close||'')!==(row[8]||'')||
     row[4]!==''&&item.href!==row[4]))return false
  fit.delete(key)
 }
 if(keys.size||fit.size)return false
 if(Object.hasOwn(prior,'listingNotices')&&
    JSON.stringify(prior.listingNotices)!==JSON.stringify(texasNotices(prior,archive)))return false
 if(!recovery&&!Object.hasOwn(prior,'registerSha256'))return true
 const witness=recovery?prior.retainedRegisterSha256:prior.registerSha256
 return witness===await texasRegisterHash(b.key,archive)
}
// Four recent page deltas are useful for diagnostics, but their lifetime
// depends on unrelated listings. Retain the latest alert behind each
// surviving fit row as well, including a still-pending absence. Preserve
// legacy code-only scope without guessing which buyer it belonged to.
function texasChanges(result,history,recent){
 const pending=new Set(),codes=new Set()
 for(const {id,buyer,href} of [...result.items,...(result.missing?.items||[])]){
  pending.add(JSON.stringify([id,buyer,href]))
  codes.add(id)
 }
 const kept=[]
 for(const [index,change] of history.entries()){
  const routes=change.routes?.filter(route=>pending.delete(JSON.stringify(route)))
  const wanted=routes?new Set(routes.map(r=>r[0])):codes
  const added=change.added.filter(id=>wanted.has(id))
  const revised=change.revised.filter(id=>wanted.has(id))
  if(!routes)for(const id of [...added,...revised])codes.delete(id)
  if(index<recent)kept.push(change)
  else if(added.length||revised.length)
   kept.push({at:change.at,added,revised,removed:[],...(routes?{routes}:{})})
 }
 return kept
}
// Store consecutive runs on the same sealed snapshot as the items.
// Positions refer only to this board's own route-sorted array. Expand
// against those exact rows before comparing a different response.
const bonfireOrder=items=>items.slice().sort((a,b)=>a.href<b.href?-1:a.href>b.href?1:0)
function bonfireTimes(board){
 const stamps=new Map()
 if(board.missing?.bfTimes){
  const ordered=bonfireOrder(board.items)
  let cursor=0
  for(const [start,end,at] of board.missing.bfTimes){
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<cursor||
      end<=start||end>ordered.length||!Number.isFinite(Date.parse(at)))throw Error('layout')
   for(let n=start;n<end;n++)stamps.set(ordered[n].href,at)
   cursor=end
  }
 }
 return stamps
}
// Four recent diagnostic deltas can rotate out a deferred screening.
// Preserve only its last exact stamp, not a new tracked alert. A large
// batch can also have more changes than the public list of 50.
function bonfireReceipts(prior,result,history){
 const dropped=history[4],latest=history[0]
 const capped=latest?.at===result.checked&&(latest.added.length===50||latest.revised.length===50)
 if(!dropped&&!prior.missing?.bfTimes&&!capped)return
 const before=new Map(prior.items.map(i=>[i.href,i]))
 const stamps=bonfireTimes(prior),runs=[]
 for(const [n,row] of bonfireOrder(result.items).entries()){
  const id=bonfireDetail(row.href)
  if(!id||row.kind!=='Solicitation')continue
  const old=before.get(row.href)
  const same=old&&old.id===row.id&&old.buyer===row.buyer
  const mentions=c=>c?.postings?.some(([code,key])=>code===row.id&&key==='bf-'+id)
  // A new entry in the diagnostic window already has its own stamp.
  if(latest?.at===result.checked&&mentions(latest))continue
  let stamp=same?stamps.get(row.href):undefined
  if(capped&&(!same||noticeChanges([old],[row]).revised.length))stamp=result.checked
  if(!stamp&&same&&mentions(dropped)&&!result.changes.some(mentions))stamp=dropped.at
  if(!stamp)continue
  const last=runs.at(-1)
  if(last&&last[1]===n&&last[2]===stamp)last[1]++
  else runs.push([n,n+1,stamp])
 }
 if(runs.length)result.missing.bfTimes=runs
}
// The secondary directory includes non-matches. A narrower product
// rule can remove a screen while the exact public posting is still
// present. Only a full, unambiguous observation can clear that false
// absence. Leave tracked references and changed postings for review.
function secondaryAbsences(prior,rows,records){
 const clean=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
 const observed=new Map()
 for(const r of rows)observed.set(r.id,observed.has(r.id)?null:r)
 const keep=i=>{
  const r=observed.get(i.id)
  if(!r||r.groups.length||r.kind!=='Solicitation'||!r.due||!r.posted||
     !r.label||r.label.length>=145||statusAlert(r.label)||
     !['kind','href','buyer','label','state','posted','due','rev','close'].every(k=>i[k]===r[k]))return true
  return records.some(p=>clean(p.code)===clean(i.id)||p.url===i.href||p.links?.some(l=>l.url===i.href))
 }
 return {...prior,items:prior.items.filter(keep),missing:prior.missing&&
  {...prior.missing,items:(prior.missing.items||[]).filter(keep)}}
}
export const savedWashington=Symbol('Last validated Washington grid')
function verifiedGrid(b,prior){
 return washGrid(b)&&prior.checked&&(prior.confirmedUrl===b.url||prior.savedGridAt===prior.checked)
}
// The secondary feed can publish one code for two buyers on one
// detail URL. Code-only diagnostics must not reopen the untouched job.
// Index stamps against the paired snapshot, including absences. Carry
// them past rotation of the four public change lists.
export const buyerTimes=Symbol('Buyer receipt stamps')
function snapshotTimes(board){
 const rows=[...board.items,...(board.missing?.items||[])]
 const times=new Map()
 if(!Array.isArray(board.missing?.buyerTimes))return times
 for(const pair of board.missing.buyerTimes){
  if(!Array.isArray(pair)||pair.length!==2)continue
  const [index,at]=pair
  if(Number.isSafeInteger(index)&&rows[index]&&(at===null||typeof at==='string'&&
     Date.parse(at)>0&&Date.parse(at)<=Date.parse(board.checked)))times.set(listingIdentity(rows[index]),at)
 }
 return times
}
// ODOT and county IonWave grids validate unique references or (for split
// responses) exact detail links. A busy grid can evict the fourth
// change, or exceed 50 changes at once. Carry the review stamp with
// the exact listing across reordering and loss. Keep the public history
// bounded without extending the lifetime of any change or deferral.
function gridReceipts(prior,result){
 const previous=snapshotTimes(prior)
 const old=new Map(prior.items.map(i=>[listingIdentity(i),i]))
 const stamps=[]
 for(const [n,row] of [...result.items,...result.missing.items].entries()){
  const key=listingIdentity(row),before=old.get(key)
  if(!row.missingSince&&(!before||noticeChanges([before],[row]).revised.length)){
   stamps.push([n,result.checked])
   continue
  }
  // Migrate only a legacy stamp that work.js would have used for
  // this detail. A sibling can share the solicitation number.
  const posting=postingId(row.href)
  const at=previous.get(key)??prior.changes?.find(c=>
   (c.added.includes(row.id)||c.revised.includes(row.id))&&
   (!posting||!c.postings||c.postings.some(([id,p])=>id===row.id&&p===posting)))?.at
  if(at)stamps.push([n,at])
 }
 if(stamps.length)result.missing.buyerTimes=stamps
}
// Keep status-only corrections behind an existing screen or loss.
// A 304 can retire that loss, so keep the notice independent of row
// positions. Never promote a non-match into the work or coverage list.
export const aliasNotices=Symbol('Secondary status observations')
function bindAliasNotices(prior,result,observed){
 const scope=i=>JSON.stringify([i.id,i.buyer])
 const hosts=new Set([...result.items,...result.missing.items].map(scope))
 const previous=prior[buyerTimes]===false?[]:prior.missing?.aliasNotices||[]
 const facts=({id,buyer,state,href,label,due,posted})=>({id,buyer,state,href,label,due,posted})
 const stamps=new Map(previous.map(i=>[JSON.stringify(facts(i)),i.since]))
 const notices=new Map()
 for(const i of observed??previous){
  if(i.groups?.length||!hosts.has(scope(i))||!statusAlert(i.label))continue
  const row=facts(i),key=JSON.stringify(row)
  notices.set(key,{...row,since:stamps.get(key)||result.checked})
 }
 if(notices.size)result.missing.aliasNotices=[...notices.values()]
}
function bindSecondaryTimes(prior,result,observed){
 bindAliasNotices(prior,result,observed)
 const repair=prior[buyerTimes]===false
 const previous=repair?new Map():snapshotTimes(prior)
 const old=new Map(prior.items.map(i=>[listingIdentity(i),i]))
 const rows=[...result.items,...result.missing.items]
 const buyers=new Map(),shared=new Set()
 for(const i of [...prior.items,...(prior.missing?.items||[]),...rows]){
  const scope=JSON.stringify([i.buyer,i.state||'US'])
  if(buyers.has(i.id)&&buyers.get(i.id)!==scope)shared.add(i.id)
  buyers.set(i.id,scope)
 }
 const stamps=[]
 for(const [n,i] of rows.entries()){
  const key=listingIdentity(i)
  if(!repair&&!shared.has(i.id)&&!previous.has(key))continue
  const before=old.get(key)
  const changed=!i.missingSince&&(!before||noticeChanges([before],[i]).revised.length)
  const legacy=()=>prior.changes?.find(x=>x.added.includes(i.id)||x.revised.includes(i.id))?.at||null
  stamps.push([n,repair||changed?result.checked:previous.has(key)?previous.get(key):legacy()])
 }
 if(stamps.length)result.missing.buyerTimes=stamps
}
export async function refresh(b,prev,at,fetcher=fetch,log,records=snapshot.records,stage){
 let postingNotices,outsideScreen,secondaryRows,gridRows
 const absence=(prior,next)=>{
  if(b.format==='bonfire')return keepBonfireStatus(null,prior,next,at,records,postingNotices,outsideScreen)
  if(washGrid(b))return keepWashingtonStatus(prior,next,at,records,postingNotices,outsideScreen,verifiedGrid(b,prior),gridRows)
  if(secondaryRows)prior=secondaryAbsences(prior,secondaryRows,records)
  return retain(prior.missing,prior,next,at,b.format==='campusTable'||b.format==='cityBids'||b.key==='jgDASIowa'||b.key==='fdlwi'||b.key==='newtonks'?b.key:b.format)
 }
 const prior=prev||b
 let diagnostic={page:1,stage:'request'}
 // The shard timestamp is shared by serialized pages. Track a fixed
 // duration band per actual request, without retaining exception text.
 let started=Date.now(),signal,attempts,retry
 async function request(url,headers){
  retry=undefined
  started=Date.now()
  // WEBS and the Franklin County RSS can exceed 16s before headers.
  // Allow the scheduled GET more time without retrying or changing holds.
  const slow=b.key==='wa'&&b.format==='wa'||franklinCode(b)&&url===b.url
  signal=AbortSignal.timeout(slow?30000:16000)
  const res=await fetcher(url,{...(headers?{headers}:{}),redirect:'manual',signal})
  if([301,302,303,307,308].includes(res.status))diagnostic.redirect=redirectScope(url,res)
  retry=res.headers.get('retry-after')
  return res
 }
 try{
  const url=address(b,at)
  // A validator can confirm identical WEBS bytes across midnight even
  // though the calendar has changed. Only reuse same-day parsed rows.
  const websDay=b.format==='wa'?new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'}):null
  // Indiana's old filter dropped named restroom paper. Re-parse the
  // next scheduled body once before accepting validators for this board.
  // WEBS also needs a full pass for combined promotional and branded goods.
  // The mixed-supply filter also changes the West Ada projection
  // and its index copies. Two towel searches also need a full body.
  // Use their normal slots, never extra requests.
  // A date-only Indiana snapshot cannot validate the new response clocks.
  // Re-read WEBS once for event references and pre-bid requirements.
  // Older PA snapshots omit extensions and report amendment as start.
  // A legacy grid could split one ID across the register and screens.
  // Collect the new event counts during the next scheduled full read.
  const filterVersion=eventCounts(b)&&portalPair(b)?eventVersion(b):b.key==='wa'&&b.format==='wa'?2:
   (b.key==='arosp'&&b.format==='arosp'||b.key==='nyscr'&&b.format==='nyscr'||b.key==='bfwestada'&&b.format==='bonfire'||b.format==='gc'&&['gc10','gc26','gc299','gc23','gc249'].includes(b.key))?1:null
  const conditional=b.format!=='leavenworth'&&b.format!=='denver'&&b.format!=='hendersonSchools'&&(!filterVersion||prev?.filterVersion===filterVersion)&&
   b.format!=='countyPage'&&b.format!=='buyNet'&&b.format!=='fairfaxVa'&&b.key!=='bflouisvilleky'&&b.format!=='laDpw'&&b.format!=='alamedaCa'&&b.format!=='johnstonNc'&&b.format!=='jeffersonAl'&&b.format!=='sedgwickKs'&&b.format!=='portageOh'&&b.format!=='countyOpen'&&b.format!=='milwaukeeWi'&&b.format!=='charlotteFl'&&b.format!=='baldwinAl'&&b.format!=='cumberlandNj'&&b.format!=='schenectadyNy'&&b.format!=='henricoVa'&&b.format!=='westchesterNy'&&b.format!=='cameronTx'&&b.format!=='lawrencePa'&&b.format!=='ulsterNy'&&b.format!=='newberrySc'&&b.format!=='chesterfieldSc'&&b.format!=='passaic'&&b.format!=='sullivanNy'&&b.format!=='worcesterMd'&&b.format!=='kentMd'&&b.format!=='sussexDe'&&b.format!=='mnosp'&&b.format!=='howard'&&b.format!=='highland'&&b.format!=='anderson'&&b.format!=='clermont'&&b.format!=='lakeOhio'&&b.format!=='summitOhio'&&b.format!=='lapac'&&b.format!=='clarkRfp'&&b.format!=='skagit'&&b.format!=='miami'&&b.format!=='summit'&&b.format!=='ocean'&&b.format!=='sdLettings'&&b.format!=='salem'&&(b.format!=='tx'||!prev?.retryAt&&!prev?.failures&&prev?.pageLinks?.confirmed===pageNumber(b)&&identifiedPage(prev||{})&&Number.isSafeInteger(prev.listed)&&prev.listed>=Math.max(1,prev.read))&&
   b.format!=='ak'&&b.format!=='wayneResa'&&b.format!=='beachCalendar'&&b.format!=='franklinKy'&&b.format!=='stLouis'&&b.format!=='alBuilds'&&b.format!=='ilCdb'&&b.format!=='maDsb'&&b.format!=='idDpw'&&b.format!=='moFmdc'&&b.format!=='msDfa'&&b.format!=='njDpp'&&b.format!=='campbellKy'&&b.format!=='uwProjects'&&b.format!=='eastProvidence'&&b.format!=='overland'&&b.format!=='owensboro'&&b.format!=='portlandWater'&&b.format!=='berkeleyCA'&&b.format!=='topeka'&&b.format!=='okdot'&&b.format!=='baltimore'&&b.format!=='worcester'&&b.format!=='harfordSchools'&&b.format!=='wichita'&&b.format!=='hutchinson'&&b.format!=='boiseHousing'&&b.format!=='cityBids'&&b.format!=='memphis'&&b.format!=='waterBoard'&&b.format!=='issuerOpenings'&&b.format!=='parkBids'&&b.format!=='campusTable'&&b.format!=='aloha'&&(!websDay||prev?.websDay===websDay)&&b.format!=='idDop'&&b.format!=='uky'&&b.format!=='ion'&&canRevalidate(prev,at)&&(!b.referral||prev.confirmedUrl===url)&&url===b.url&&
   (b.format!=='bonfire'||bonfireReusable(b,prev,records,at))
  const headers=conditional?{'If-None-Match':prev.etag}:{}
  const res=await request(url,headers)
  if(res.status===304&&conditional){
   // A mismatched validator cannot confirm the retained feed. Preserve
   // the previous bytes and request a full listing on the next rotation.
   if(res.headers.has('etag')&&
      res.headers.get('etag').replace(/^W\//,'')!==prev.etag.replace(/^W\//,''))throw Error('layout')
   const retained={...prev,checked:at,attempted:at,unchanged:true,missing:await absence(prev,prev)}
   // The prior measurement now comes from the validated snapshot, even
   // when the last full download had changed the number of listings.
   if(b.format==='syndication')bindSecondaryTimes(prev,retained)
   if(b.format==='tx')retained.previousListed=prev.listed
   // The old index digest was for the pre-304 pair. Recompute only
   // after the register gets the new checked time. Never charge the
   // new snapshot for the obsolete digest at its capacity boundary.
   if(portalPair(b))delete retained.portalPairSha256
   if(countedCivic(b))delete retained.civicPairSha256
   if(b.format==='bonfire'){
    delete retained.bonfirePairSha256
    if(prev.missing?.bfTimes)retained.missing.bfTimes=prev.missing.bfTimes
   }
   if(b.format==='gc'){
    delete retained.indexPairSha256
    delete retained.warningSha256
    delete retained.warningRecoverySha
   }
   if((retained.missing.aliasNotices||retained.missing.buyerTimes||retained.missing.bfTimes||retained.missing.statusOnly||retained.missing.statusNotices||retained.missing.outsideScreen||retained.missing.mdGaps)&&new TextEncoder().encode(JSON.stringify(retained)).length>115000)throw Error('capacity')
   return remember(b,prev,retained)
  }
  let body=await listingBody(res,diagnostic)
  if(b.format==='countyPage'){
   diagnostic.stage='parser'
   const pageHash=await pageEvidence(b,body)
   log?.([])
   const pageChanged=prior.pageHash!==pageHash?at:prior.pageChanged
   return {checked:at,attempted:at,pageHash,pageChanged,read:0,items:[],changes:[]}
  }
  if(b.format==='sdLettings'){
   diagnostic.stage='navigation'
   const target=advertised(b,body,at)
   diagnostic={page:2,stage:'request'}
   const res=await request(target.href)
   body={index:body,detail:await listingBody(res,diagnostic)}
  }
  if(b.format==='ion'&&!directGrid(b)){
   diagnostic.stage='navigation'
   const path=body.match(/<a href="(SourcingEvents\.aspx\?e=[\w~-]+)"[^>]*aria-label="Current Bids"/i)?.[1]
   if(!path)throw Error('layout')
   diagnostic={page:2,stage:'request'}
   const verifyTarget=checkedLanding(b,body)
   const page=await request(new URL(path,b.url).href)
   body=await listingBody(page,diagnostic)
   if(verifyTarget){
    diagnostic.stage='parser'
    checkTarget(body,path)
   }
  }
  diagnostic.stage='parser'
  let oceanRows
  const summaries=b.key==='arosp'||localRegister(b.key)||b.format==='leavenworth'||b.format==='hendersonSchools'||b.format==='overland'||b.format==='in'||b.format==='eastProvidence'||b.format==='wayneResa'||b.format==='franklinKy'||b.format==='beachCalendar'||b.format==='alBuilds'||b.format==='ilCdb'||b.format==='idDpw'||b.format==='moFmdc'||b.format==='msDfa'||b.format==='njDpp'||b.format==='lapac'||b.format==='fairfaxVa'||['county21037','topekametro','okdot','county24510','hcpsmd','wichitaks','hutchks','meridianmi','bcha','tnmata','jsual','esuhsd','kean','msumi','marshall','ums','truman','iu','usao','boise','uconn','msstate','usm','kentstate','harper','hsu','ualr','ilnpd','idsde','idjc','mht','pvdri','smcps','waubonsee','cwi','wlu','uofl','tntech','uncsystem'].includes(b.key)?new Map():undefined
  const capture=b.format==='syndication'?rows=>{
   secondaryRows=rows
   if(log)log(rows)
  }:b.format==='bonfire'||washGrid(b)?rows=>{
   // An issuer can replace a product title with just “Cancelled”.
   // Keep only the public identity, outside the screening projection.
   if(washGrid(b))gridRows=rows
   postingNotices=[]
   outsideScreen=[]
   for(const r of rows)if(!r.groups.length)
    (statusAlert(r.label)?postingNotices:outsideScreen).push([r.href,r.id])
   if(log)log(rows)
  }:log
  const next=parseBoard(b,body,false,b.format==='ocean'?rows=>{oceanRows=rows}:capture,at,summaries)
  // Renew screening after text edits without retaining a description
  // or exposing any of its contact details in the source snapshot.
  const earlier=b.format==='lapac'||b.format==='in'?new Map(prior.items.map(i=>[i.id,i])):null
  if(summaries)for(const item of next.items){
   if(earlier&&!summaries.has(item.id))throw Error('layout')
   const bytes=new TextEncoder().encode(summaries.get(item.id))
   const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
   const digest=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')
   if(earlier){
    // Establish a baseline without reopening unchanged legacy reviews.
    // Keep the change stamp through unrelated rotations and reversions.
    const before=earlier.get(item.id)
    if(b.format==='in'){
     // A title and response time can stay fixed through an IDOA
     // requirements change. Keep only the digest and last change time.
     item.idoaDigest=digest
     if(before&&(before.idoaDigest||before.buyer!==item.buyer))item.rev=before.idoaDigest===digest?before.rev:'IDOA '+at
     continue
    }
    item.lapacDigest=digest
    if(before?.lapacDigest&&before.lapacDigest!==digest)item.lapacAt=at
    else if(before?.lapacAt)item.lapacAt=before.lapacAt
   }else item.rev+=' '+digest
  }
  if(oceanRows){
   Object.assign(next,await sampleOcean(body,oceanRows,prev?.samples,at,async (href,samples)=>{
    // Preserve rotation order without reusing subject hints after an outage.
    attempts=Object.fromEntries(Object.entries(samples).map(([id,{at,opening}])=>[id,{at,opening}]))
    diagnostic={page:2,stage:'request'}
    const page=await listingBody(await request(href),diagnostic)
    diagnostic.stage='parser'
    return page
   }))
   log?.(oceanRows)
  }
  diagnostic.stage='snapshot'
  const delta=noticeChanges(prior.items,next.items,b.format==='tx')
  const history=Object.values(delta).some(v=>v.length)?[{at,...delta},...(prior.changes||[])]:prior.changes||[]
  const changes=history.slice(0,4)
  const result={...next,checked:at,attempted:at,changes,missing:await absence(prior,next)}
  if(websDay)result.websDay=websDay
  if(filterVersion)result.filterVersion=filterVersion
  if(b.format==='syndication')bindSecondaryTimes(prior,result,secondaryRows)
  if(b.format==='bonfire')bonfireReceipts(prior,result,history)
  if(countyIonCode(b)||['topeka','campbellKy','okdot'].includes(b.format))gridReceipts(prior,result)
  if(b.format==='tx'&&Number.isSafeInteger(prior.listed))result.previousListed=prior.listed
  if(b.referral)result.confirmedUrl=url
  const tag=b.format!=='sdLettings'&&b.format!=='ocean'&&b.format!=='ion'&&res.headers.get('etag')
  if(url===b.url&&validTag(tag)){
   result.etag=tag
   result.downloaded=at
  }
  if(b.format==='tx'){
   result.changes=texasChanges(result,history,4)
   // Account for the mandatory register witness before accepting
   // the page. It is added after the parser, even for an omitted row.
   if(!texasFits(result,',"registerSha256":""'.length+64))throw Error('capacity')
  }
  if(new TextEncoder().encode(JSON.stringify(result)).length>115000){
   // A full Bonfire or state response can fit without its cache
   // validator. Prefer the complete fresh evidence to another outage.
   // Never truncate a listing, revision or retained absence to fit.
   if((b.format!=='bonfire'&&!portalPair(b))||!result.etag)throw Error('capacity')
   delete result.etag
   delete result.downloaded
   if(new TextEncoder().encode(JSON.stringify(result)).length>115000)throw Error('capacity')
  }
  if(stage)await stage()
  return remember(b,prev,result)
 }catch(e){
  if(e===pendingRecovery)diagnostic.stage='snapshot'
  const failure=/^(HTTP \d+|large|layout|capacity|challenge|login|successor portal)$/.test(e.message)?e.message:
   e.name==='SyntaxError'||b.format==='scmore'&&e.message==='incomplete SCBO listing'?'layout':'unavailable'
  if(failure==='unavailable'&&['request','body'].includes(diagnostic.stage)){
   const elapsed=Date.now()-started
   diagnostic.duration=elapsed>=15000?'15s+':elapsed>=5000?'5-15s':elapsed>=1000?'1-5s':'under 1s'
   diagnostic.transport=signal?.aborted||e.name==='TimeoutError'?'timeout':
    e.name==='AbortError'?'aborted':'unknown'
  }
  const civicCheck=b.format==='civic'&&diagnostic.stage==='parser'&&e instanceof CivicLayout?e.check:null
  const gridFailure=diagnostic.stage==='parser'&&diagnostic.page===2&&e instanceof IonLayout
  const ionCheck=gridFailure&&leeGrid(b)?ionReason(e.check):null
  const washCheck=gridFailure&&washGrid(b)?washReason(e.check):null
  const clarkCheck=clarkCode(b)&&diagnostic.stage==='parser'&&e instanceof ClarkLayout?e.check:null
  const skagitCheck=skagitCode(b)&&diagnostic.stage==='parser'&&e instanceof SkagitLayout?e.check:null
  const westchesterCheck=westchesterCode(b)&&diagnostic.stage==='parser'&&e instanceof WestchesterLayout?e.check:null
  const sedgwickCheck=sedgwickCode(b)&&diagnostic.stage==='parser'&&e instanceof SedgwickLayout?e.check:null
  const azCheck=b.key==='az'&&b.format==='az'&&diagnostic.stage==='parser'&&e instanceof ArizonaLayout?azReason(e.check):null
  const websCheck=websBoard(b)&&diagnostic.stage==='parser'&&e instanceof WebsLayout?e.check:null
  const summitOhioCheck=summitOhioCode(b)&&diagnostic.stage==='parser'&&e instanceof SummitOhioLayout?e.check:null
  const openCheck=openCode(b)&&diagnostic.stage==='parser'&&e instanceof OpenLayout?e.check:null
  const rssCheck=b.format==='cumberlandNj'&&diagnostic.stage==='parser'&&e instanceof CumberlandLayout?e.check:null
  // Preserve the last verified grid for holds only. A failed refresh
  // must never attest the current origin or a new issuer observation.
  const saved=verifiedGrid(b,prior)
  return {...(saved?{savedGridAt:prior.checked}:{}),...(e instanceof ArchiveUnavailable?{archivePending:true}:{}),...(ionCheck?{ionCheck}:{}),...(washCheck?{washCheck}:{}),...(clarkCheck?{clarkCheck}:{}),...(skagitCheck?{skagitCheck}:{}),
   ...(westchesterCheck?{westchesterCheck}:{}),
   ...(sedgwickCheck?{sedgwickCheck}:{}),
   ...(azCheck?{azCheck}:{}),
   ...(websCheck?{websCheck}:{}),
   ...(websCheck==='notice fields'&&websIssue(e.field)?{websField:e.field}:{}),
   ...(summitOhioCheck?{summitOhioCheck}:{}),
   ...(openCheck?{openCheck}:{}),...(rssCheck?{rssCheck}:{}),...(civicCheck?{civicCheck}:{}),...(attempts?{samples:attempts}:{}),read:prior.read,listingKeys:prior.listingKeys,listingDays:prior.listingDays,listingLinks:prior.listingLinks,...(Object.hasOwn(prior,'listingClocks')?{listingClocks:prior.listingClocks}:{}),listed:prior.listed,previousListed:prior.previousListed,items:prior.items,checked:prior.checked,missing:prior.missing||null,changes:prior.changes||[],
   attempted:at,failure,diagnostic,...cooldown(failure,prev,at,e.retry??retry)}
 }
}
export async function boardObject(req,store,env){
 const id=Number(new URL(req.url).pathname.slice(1))
 const boards=slots.filter(b=>b.shard===id)
 if(!boards.length)return new Response(null,{status:404})
 const directory=new URL(req.url).search==='?directory'
 if(req.method!=='POST'){
  const batch=await store.list({prefix:directory?'dir:':'board:'})
  if(!directory)for(const b of boards)if(b.format==='tx'){
   const key='board:'+b.key
   if(batch.has(key))batch.set(key,await texasSnapshot(b,batch.get(key),batch.get(statusKey(b))))
   batch.delete(statusKey(b))
  }
  if(directory)for(const [name,value] of batch)if(value&&(Object.hasOwn(value,'indexWarnings')||Object.hasOwn(value,'warningRecoverySha'))){
   const {indexWarnings,warningRecoverySha,...visible}=value
   batch.set(name,visible)
  }
  if(directory&&batch.has('dir:syndication'))
   batch.set('dir:syndication',await secondaryView(batch.get('dir:syndication')))
  return Response.json({shard:id,updates:Object.fromEntries(batch)})
 }
 const now=Date.now()
 const tick=Math.floor(now/hour),at=new Date(now).toISOString()
 const selected=boards.filter(b=>dueAt(b,tick))
 if(selected.length){
  const hostKey=b=>'pause:'+new URL(b.url).hostname
  const rateKey=b=>b.format==='bonfire'?'pause:bonfirehub.com':hostKey(b)
  const batch=await store.get([...new Set(selected.flatMap(b=>['board:'+b.key,hostKey(b),rateKey(b)]))])
  const due=selected.filter(b=>now-Date.parse(batch.get('board:'+b.key)?.attempted||'2000-01-01')>hour/2)
  // A shared hold can cost the statewide portal a full rotation.
  // On its next regular turn only, serve a previously deferred Utah
  // board first within its serial lane. All normal hold checks still
  // run per visit, including a new 429 from the first tenant.
  const recovery=due.findIndex(b=>stateRecovery(b,batch.get('board:'+b.key)))
  if(recovery>0){
   const first=due.findIndex(b=>b.format==='bonfire')
   due.splice(first,0,...due.splice(recovery,1))
  }
  // A short incident used to consume the same two requests every
  // rotation. Prefer previously deferred pages when eligible again.
  // Use last attempt, not success, so an outage cannot monopolize a lane.
  // A buyer may share this shard, but never the index retry queue.
  // Reorder only index positions and keep other host lanes intact.
  const searches=due.filter(b=>b.format==='gc')
  if(searches.length>1){
   const attempted=b=>Date.parse(batch.get('board:'+b.key)?.attempted)||0
   // At equal age, a missed 16h search waits twice as long for its next turn.
   searches.sort((a,b)=>attempted(a)-attempted(b)||(b.every||8)-(a.every||8))
   let index=0
   for(let i=0;i<due.length;i++)if(due[i].format==='gc')due[i]=searches[index++]
  }
  // The secondary search index runs serially here and across shards.
  // Count only consecutive, fully timed-out requests in this dispatch.
  // A response (including a parsing failure) breaks the streak.
  let slowIndex=0
  await runBatch(due,async b=>{
   const k='board:'+b.key
   const host=hostKey(b)
   let prior=batch.get(k)
   if(paused(prior,now))return
   const split=b.format==='tx'&&Object.hasOwn(prior||{},'noticeSha')
   if(b.format==='tx')prior=await texasSnapshot(b,prior,split?await store.get(statusKey(b)):undefined)
   const gate=hostGate(env,b.url)
   const hold=[batch.get(host),batch.get(rateKey(b))].find(r=>paused(r,now))||await gate?.()
   let rows
   // Reuse the existing directory read. A broken pair requires a full
   // response at this slot and cannot supply prior rotation evidence.
   const name='dir:'+b.key
   // Even an unconditional 200 would turn substituted secondary
   // rows into invented removals. Check history independently of
   // validator age, including when a host hold prevents a request.
   const secondary=b.key==='syndication'
   const verify=!!prior&&(secondary||!hold&&(b.format==='tx'||canRevalidate(prior,at)))
   // The index archive is already read once on every outcome.
   // Build it within refresh so a full warning reserve follows the
   // ordinary capacity cooldown and cannot split the atomic pair.
   const prefetch=verify||secondary||b.format==='gc'
   let archive=prefetch?await store.get(name):undefined
   let indexArchive
   const broken=verify?!await pairedDirectory(b,prior,archive):secondary&&!!archive?.witnessed
   // Decide validator eligibility on the original bytes. Restoring
   // warnings can never make a damaged pair eligible for a 304.
   let pendingWarnings=false
   if(b.format==='gc'&&(!verify||broken)){
    const repaired=await restoreWarnings(b,prior,archive)
    if(repaired)[prior,archive,pendingWarnings]=repaired
   }
   const last=prior||b
   // An aligned legacy register without a stamp can carry history
   // across migration. A different timestamp or broken proof cannot.
   const quarantine=secondary&&broken&&(!prior||!!prior.secondarySha256||!archive||
    !Array.isArray(archive.rows)||archive.checked!==prior.checked||
    !!archive.failed!==!!prior.failure||!!archive.unpaired||!!archive.witnessed)
   const gap=secondary&&broken&&(quarantine||!!prior.etag||!!prior.downloaded)
   const previous=broken&&prior?
    {...prior,etag:undefined,...(b.format==='tx'?{pageLinks:undefined,listed:undefined}:{})}:
    // Legacy snapshots can support identity drift, never reuse their
    // validator before a full response establishes the register hash.
    b.format==='tx'&&prior&&!prior.registerSha256?{...prior,etag:undefined}:prior
   // Never copy positional stamps out of an unpaired snapshot.
   // Renew on the next full recovery, never on a failed request.
   if(quarantine&&(previous?.missing?.buyerTimes||previous?.missing?.aliasNotices))previous[buyerTimes]=false
   const next=hold?{
    read:last.read,listingKeys:last.listingKeys,listingDays:last.listingDays,listingLinks:last.listingLinks,...(Object.hasOwn(last,'listingClocks')?{listingClocks:last.listingClocks}:{}),listed:last.listed,previousListed:last.previousListed,items:last.items,checked:last.checked,changes:last.changes||[],missing:last.missing||null,
    ...(verifiedGrid(b,last)?{savedGridAt:last.checked}:{}),
    attempted:last.attempted||null,failures:last.failures||0,failure:'host cooldown',...hold
   }:await refresh(b,previous,at,fetch,r=>{
    // A full download cannot reconstruct omissions from earlier
    // captures. Keep the previous pair until both scopes are known.
    if(pendingWarnings)throw pendingRecovery
    rows=r
    if(b.format==='gc')indexArchive=register(r,archive||boardSeed[b.key],at)
   },snapshot.records,secondary?async()=>{
    // Stage history inside the same failure boundary as the board.
    // A full response never authorizes dropping verified packed rows.
    const history=archive||boardSeed[b.key]
    const old=history?.unpaired||quarantine?{rows:[],historyGap:true}:
     gap?{...history,historyGap:true}:history
    const protect=!broken&&!!prior?.secondarySha256&&!!archive?.removedGzip
    indexArchive=await registerSecondary(rows,old,at,protect)
   }:undefined)
   if(b.format==='countyPage'&&next.failure){
    next.pageHash=last.pageHash
    next.pageChanged=last.pageChanged
   }
   const writes={[k]:next}
   if(!hold&&b.format==='gc'&&host==='pause:www.governmentcontracts.us'){
    const d=next.diagnostic
    slowIndex=next.failure==='unavailable'&&d?.stage==='request'&&
     d.transport==='timeout'&&d.duration==='15s+'?slowIndex+1:0
    if(slowIndex>=2){
     // Only defer siblings for this run. Keep the failed page's own
     // retry, earlier attempts and longer manual/server holds separate.
     writes[host]={manualHold:false,retryAt:new Date(Date.now()+15*60000).toISOString()}
     batch.set(host,writes[host])
    }
   }
   if(hostFailure(next.failure,next,now)){
    const key=next.failure==='HTTP 429'?rateKey(b):host
    writes[key]={retryAt:next.retryAt||null,manualHold:!!next.manualHold}
    batch.set(key,writes[key])
   }
   if(next.unchanged){
    const old=prefetch?archive:await store.get(name)
    // A validator belongs to a specific listing, not to whatever
    // directory happens to be on disk. A missing or unpaired archive
    // needs a full refresh. Never promote a seed to a current capture.
    if(b.key==='syndication'&&(!old||old.failed||old.checked!==prior.checked||!Array.isArray(old.rows))){
     delete next.etag
     writes[name]={...(Array.isArray(old?.rows)?old:boardSeed[b.key]),failed:true,historyGap:true}
    }else if(old){
     writes[name]={...old,checked:at}
     if(b.format==='tx')writes[name].rows=revalidatedTexasRows(old.rows,at)
    }else delete next.etag
   }else if(next.failure){
    const old=(prefetch?archive:await store.get(name))||boardSeed[b.key]
    if(old)writes[name]={...old,failed:true}
    if(b.format==='tx'&&!broken){
     // A hold skips pairing until the next eligible dispatch. Never
     // mint a digest from unverified bytes or retain the validator.
     const proof=prior?.failure?prior.retainedRegisterSha256:prior?.registerSha256
     if(proof){
      next.retainedRegisterSha256=proof
      if(prior.statusDepartures)next.statusDepartures=prior.statusDepartures
      if(prior.statusEpoch)next.statusEpoch=prior.statusEpoch
      if(prior.listingNotices)next.listingNotices=prior.listingNotices
     }
    }
   }else if(indexArchive)writes[name]=indexArchive
   else if(rows){
    const history=(prefetch?archive:await store.get(name))||boardSeed[b.key]
    writes[name]=register(rows,history,at)
    // At most 100 public detail numbers of 15 digits each. Keep
    // these with the matching register, including on a failed retry.
    if(washGrid(b)&&next.missing.roleChanges)writes[name].roleChanges=next.missing.roleChanges
   }
   if(b.format==='gc'&&writes[name]){
    // A 304 advances the capture without rebuilding the register.
    // Retire expired paths before budgeting the next reserve.
    if(next.unchanged&&writes[name].mdPaths){
     const paths=writes[name].mdPaths.filter(([,until])=>until>now)
     if(paths.length)writes[name].mdPaths=paths
     else delete writes[name].mdPaths
    }
    if(!next.failure)await saveWarnings(b,next,writes[name],prior,archive)
    else if(prior?.warningSha256){
     next.warningSha256=prior.warningSha256
     if(validSeal(prior.warningRecoverySha))next.warningRecoverySha=prior.warningRecoverySha
     if(pendingWarnings)next.warningRecoveryPending=true
    }
   }
   if((b.format==='gc'||countedCivic(b)||b.format==='bonfire'||portalPair(b))&&!next.failure&&next.etag&&writes[name]){
    const proof=portalPair(b)?'portalPairSha256':countedCivic(b)?'civicPairSha256':b.format==='bonfire'?'bonfirePairSha256':'indexPairSha256'
    next[proof]=await listingPairHash(b,next,writes[name])
    if(new TextEncoder().encode(JSON.stringify(next)).length>115000){
     // Prefer a full listing on the next scheduled visit. Losing the
     // optimization cannot discard an absence or its review warning.
     delete next[proof]
     delete next.etag
     delete next.downloaded
    }
   }
   if(secondary&&writes[name]){
    const saved=writes[name]
    if(gap&&next.failure){
     saved.historyGap=true
     if(quarantine)saved.unpaired=true
    }
    // Seal the stored pair even without an ETag. A retry must
    // validate the retained rows before it can use their history.
    if(!saved.unpaired){
     next.secondarySha256=await secondaryHash(next,saved)
     if(!next.secondarySha256||new TextEncoder().encode(JSON.stringify(next)).length>115000){
      delete next.secondarySha256
      delete next.etag
      delete saved.witnessed
     }else{
      // Distinguish a lost seal from a pre-migration register.
      saved.witnessed=true
     }
    }
   }
   if(b.format==='tx'&&!next.failure&&writes[name]){
    delete next.listingNotices
    delete next.statusEpoch
    delete next.statusDepartures
    next.registerSha256=await texasRegisterHash(b.key,writes[name])
    // A prior sample may have fit before the register hash was known.
    // Even an incomplete directory (no dates) needs this final trim.
    texasFits(next)
    bindTexasDates(next,writes[name])
    // A broken pair cannot vouch for which URL had returned.
    if(!broken)bindTexasReturns(next,prior,b)
    const notices=texasNotices(next,writes[name])
    if(notices)next.listingNotices=notices
    if(!broken&&prior&&archive)bindStatusEpochs(next,prior,archive,writes[name])
   }
   if(b.format==='tx'){
    writes[k]=await storeTexas(b,next,writes)
    if(split&&!writes[k].noticeSha)writes[statusKey(b)]=null
   }
   try{
    if(gate&&writes[host])await gate(writes[host])
   }finally{await store.put(writes)}
  })
 }
 return new Response(null,{status:204})
}
async function group(env,i,write){
 const stub=env.REVIEW_LOG.getByName('notice-batches-v2-'+i)
 const result=await stub.fetch('https://boards.internal/'+i,{method:write?'POST':'GET'})
 if(!result.ok)throw Error('board shard')
 if(write)return null
 const payload=await result.json()
 if(payload.shard!==i||!payload.updates)throw Error('unexpected snapshot')
 return slots.filter(b=>b.shard===i).map(b=>{
  const saved=payload.updates['board:'+b.key]
  if(!saved)return b
  if(!Array.isArray(saved.items)||!Number.isFinite(saved.read))return {...b,failure:'invalid snapshot'}
  // A previously valid empty grid at the same URL predates county
  // verification. Preserve its timestamps and holds, without a false outage.
  if(b.archiveProof&&b.referral&&!saved.confirmedUrl&&!saved.failure&&saved.read===0&&!saved.items.length)
   return {...b,...saved,pendingScope:true}
  // A persisted check on a former origin cannot validate its replacement.
  if(b.referral&&saved.confirmedUrl!==b.url&&!saved.failure)return {...b,...saved,failure:'pending origin'}
  return {...b,...saved}
 })
}
// Do not start another shard for a shared origin until the preceding
// object has had time to persist any hold. Preserve object IDs and slots.
export async function dispatchShards(tick,send,core=[],inventory=slots){
 const pending=new Map()
 // Give hourly notices priority. The same origin must finish publishing
 // its hold before another market object or rotating shard may run.
 for(const f of core)pending.set(f,new Set([new URL(f.url).hostname]))
 for(const b of inventory){
  if(!dueAt(b,tick))continue
  if(!pending.has(b.shard))pending.set(b.shard,new Set())
  pending.get(b.shard).add(b.format==='bonfire'?'bonfirehub.com':new URL(b.url).hostname)
 }
 // Reverse the starting order in alternating 16-hour cycles. A fixed
 // 8-hour swap always sends certain 16-hour queries last. Both shards
 // still serialize behind the same coordinator and every existing hold.
 const index=[...pending].filter(([id,hosts])=>typeof id==='number'&&
  hosts.has('www.governmentcontracts.us'))
 if(index.length===2&&Math.floor(tick/8)%2!==Math.floor(tick/16)%2){
  const [id,hosts]=index[0]
  pending.delete(id)
  pending.set(id,hosts)
 }
 const active=new Set(),failures=[]
 async function consume(){
  while(pending.size){
   const entry=[...pending].find(([,hosts])=>![...hosts].some(h=>active.has(h)))
   if(!entry)return // A busy consumer will pick up deferred shards on release.
   const [id,hosts]=entry
   pending.delete(id)
   for(const h of hosts)active.add(h)
   try{await send(id)}catch(e){failures.push(e)}
   finally{for(const h of hosts)active.delete(h)}
  }
 }
 await Promise.all(Array.from({length:6},consume))
 if(failures.length)throw new AggregateError(failures,'Incomplete board refresh')
}
export async function scheduleBoards(env,core=[],refreshCore){
 await dispatchShards(Math.floor(Date.now()/hour),job=>
  typeof job==='number'?group(env,job,true):refreshCore(env,job),core)
}
// Texas listings move between numbered pages. Use the freshest observation
// per solicitation and agency, independent of shard order. A missing or legacy
// snapshot cannot establish the unique count for the whole sampled window.
// Empty after filtering is not a missing page. Count all result blocks
// separately from eligible rows. Never project a total beyond the sample.
const sample=slots.filter(b=>b.format==='tx')
const pageNumber=b=>Number(new URL(b.url).searchParams.get('page')||1)
// Keep one prior scheduled observation, never a chain or extra request.
// A missed rotation or capacity limit costs diagnostics, not a listing.
const txTick=time=>Math.floor((time-47*60000)/hour)
function remember(b,prev,result){
 if(b.format!=='tx')return result
 delete result.priorSample
 // Rebuild after pairing with the current register, including on a 304.
 delete result.linkedAt
 delete result.returnAll
 delete result.returnSome
 delete result.returned
 if(prev?.pageLinks?.confirmed===pageNumber(b)&&prev.attempted===prev.checked&&!prev.manualHold&&!prev.retryAt&&!prev.failures&&!prev.failure&&identifiedPage(prev)&&Number.isSafeInteger(prev.listed)&&prev.listed>0&&prev.listed>=prev.read&&
   txTick(Date.parse(result.checked))-txTick(Date.parse(prev.checked))===8){
  result.priorSample={confirmed:prev.pageLinks.confirmed,listingKeys:prev.listingKeys,read:prev.read,listed:prev.listed,checked:prev.checked}
  if(new TextEncoder().encode(JSON.stringify(result)).length>115000)delete result.priorSample
 }
 return result
}
function rotationDrift(byNumber,end){
 const gaps=[],before=new Map(),after=new Map()
 function add(map,b,n){
  for(const key of b.listingKeys){
   const id=JSON.stringify(key)
   if(!map.has(id))map.set(id,new Set())
   map.get(id).add(n)
  }
 }
 for(let n=1;n<=end;n++){
  const b=byNumber.get(n),p=b.priorSample
  // Older samples recorded where we requested a listing, not which
  // page was actually returned. Require evidence on both rotations.
  if(b.pageLinks?.confirmed!==n||p?.confirmed!==n||b.checked!==b.attempted||
   !dueAt(b,txTick(Date.parse(b.checked)))||!identifiedPage(p)||!identifiedPage(b)||!Number.isSafeInteger(p.listed)||p.listed<Math.max(1,p.read)||
   txTick(Date.parse(b.checked))-txTick(Date.parse(p.checked))!==8){
   gaps.push(n);continue
  }
  if([p,b].some(row=>new Set(row.listingKeys.map(k=>JSON.stringify(k))).size!==row.read)){
   gaps.push(n);continue
  }
  add(before,p,n);add(after,b,n)
 }
 if(gaps.length)return {comparable:false,gaps}
 const hours=[...byNumber.values()].map(b=>txTick(Date.parse(b.checked)))
 if(Math.max(...hours)-Math.min(...hours)>7)return {comparable:false,reason:'mixed rotations'}
 let entered=0,left=0,moved=0,changedMembership=0,movedRepeated=0,repeatedBoth=0,tailIn=0,tailOut=0
 let becameRepeated=0,becameSingle=0
 const recurring=new Set()
 for(const [id,pages] of after){
  const old=before.get(id)
  if(!old)entered++
  else{
   // Count a move only when no page is shared across rotations.
   // Changes to a partially overlapping set count once per identity.
   const shared=[...pages].filter(n=>old.has(n))
   if(!shared.length){
    moved++
    if(pages.size>1||old.size>1)movedRepeated++
   }else if(shared.length!==pages.size||shared.length!==old.size)changedMembership++
   // Restrict changes in duplicate status to shared identities.
   // An arrival or disappearance is not a change of multiplicity.
   if(pages.size>1&&old.size>1)repeatedBoth++
   else if(pages.size>1)becameRepeated++
   else if(old.size>1)becameSingle++
   if(shared.length>1)for(const n of shared)recurring.add(n)
  }
  if(pages.has(end)&&!old?.has(end))tailIn++
 }
 for(const [id,pages] of before){
  if(!after.has(id))left++
  if(pages.has(end)&&!after.get(id)?.has(end))tailOut++
 }
 return {comparable:true,entered,left,moved,changedMembership,movedRepeated,repeatedBoth,becameRepeated,becameSingle,recurringPages:[...recurring].sort((a,b)=>a-b),
  tailIn,tailOut,tailListedDelta:byNumber.get(end).listed-byNumber.get(end).priorSample.listed}
}
// A held page can still have fresh retained rows. Keep them in the
// directory, but exclude them from both aggregate and per-page evidence.
function liveTexas(health){
 return !health.manualHold&&!health.stale&&health.retryAt===null&&health.failures===0&&
  ['current','empty'].includes(health.condition)
}
function texasWindow(pages,now){
 const end=Math.max(...sample.map(pageNumber))
 const byNumber=new Map(pages.map(b=>[pageNumber(b),b]))
 // Before the first shard commits, all forty previous pages can still
 // look healthy and internally consistent. Anchor to dispatch, not the
 // newest successful request. Keep retained identities visible separately.
 const last=txTick(now),through=new Date(last*hour+47*60000).toISOString()
 const missing=[],unavailable=[],pending=[],unmeasured=[],overlap=[],known=new Set()
 // Links on different pages are observed at different times. A highest link
 // is evidence of a navigation target only, never proof of a total or an end.
 const navigation={inspected:0,withLinks:0,highestLinked:null,beyondSample:[]}
 // Keep the legacy identified counts separate from evidence bound to
 // an actual returned page. Never extrapolate beyond this rolling sample.
 const verifiedIds=new Set(),verifiedPages=[],unbound=[]
 // A grace-period page may overlap both a fresh download and a 304.
 // Count settled identities directly, never by subtracting old row counts.
 const settledIds=new Set(),registerPages=[]
 const dates=esbdDisputes(),datePages=[]
 const clockSample={pages:[],timed:0,conflicts:0},clocks=new Map()
 let received=0,revalidated=0,eligible=0
 let measured=0,tail=null,confirmedPages=0,identified=0
 for(let n=1;n<=end;n++){
  const b=byNumber.get(n)
  if(!b){missing.push(n);continue}
  if(!liveTexas(boardHealth(b,now))){
   unavailable.push(n)
   continue
  }
  const tick=txTick(Date.parse(b.checked))
  const onTime=dueAt(b,tick)&&tick>last-8&&tick<=last
  if(!onTime)pending.push(n)
  if(Number.isSafeInteger(b.listed)&&b.listed>0&&b.listed>=b.read){
   measured++
   if(n===end)tail={listed:b.listed,eligible:b.read,previousListed:b.previousListed??null}
  }else unmeasured.push(n)
  if(confirmedTexas(b,n))confirmedPages++
  if(b.pageLinks){
   const linked=b.pageLinks.highest
   if(linked===null||Number.isSafeInteger(linked)&&linked>0&&linked<100000){
    navigation.inspected++
    if(linked!==null){
     navigation.withLinks++
     navigation.highestLinked=Math.max(linked,navigation.highestLinked??0)
     if(linked>end)navigation.beyondSample.push({page:n,linked,checked:b.checked})
    }
   }
  }
  if(!identifiedPage(b)){unbound.push(n);continue}
  identified++
  const ids=new Set(b.listingKeys.map(k=>JSON.stringify(k)))
  if(confirmedTexas(b,n)&&ids.size===b.read&&Number.isSafeInteger(b.listed)&&b.listed>=Math.max(1,b.read)){
   verifiedPages.push(n)
   for(const id of ids)verifiedIds.add(id)
   if(onTime){
    // Identity-only legacy downloads still count toward listing volume.
    // Expose which settled pages can also support metadata comparison.
    const witnessed=typeof b.registerSha256==='string'&&/^[a-f0-9]{64}$/.test(b.registerSha256)
    if(witnessed)registerPages.push(n)
    if(witnessed&&hasDays(b)){
     datePages.push(n)
     b.listingKeys.forEach(([id,buyer],i)=>dates.add(id,buyer,b.listingDays[i]))
     if(hasClocks(b)){
      clockSample.pages.push(n)
      b.listingKeys.forEach(([id,buyer],i)=>{
       const value=b.listingClocks[i],key=JSON.stringify([id,buyer,b.listingDays[i]])
       if(!value)return
       clockSample.timed++
       if(!b.listingDays[i])return
       if(!clocks.has(key))clocks.set(key,new Set())
       clocks.get(key).add(value)
      })
     }
    }
    received++
    if(b.unchanged)revalidated++
    eligible+=ids.size
    for(const id of ids)settledIds.add(id)
   }
  }else unbound.push(n)
  let repeated=0
  for(const id of ids){
   if(known.has(id))repeated++
   known.add(id)
  }
  if(repeated)overlap.push({page:n,repeated,distinct:ids.size})
 }
 const drift=missing.length||unavailable.length||unmeasured.length||pending.length||pages.length!==end?{comparable:false,reason:'incomplete window'}:rotationDrift(byNumber,end)
 // Legacy source.read includes retained identities after an outage.
 // Expose current evidence separately, deduplicated across healthy pages.
 const current={confirmedPages,identifiedPages:identified,uniqueRows:known.size}
 const verified={pages:verifiedPages,unbound,uniqueRows:verifiedIds.size}
 const settled={pages:received,downloaded:received-revalidated,revalidated,eligible,
  unique:settledIds.size,repeated:eligible-settledIds.size}
 // A count of zero covers only these paired pages. Never report it
 // as confirmation of an issuer deadline or a complete state register.
 const deadlineSample={pages:datePages,conflicts:dates.conflicts().size}
 clockSample.conflicts=[...clocks.values()].filter(times=>times.size>1).length
 return {end,through,settled,registerPages,deadlineSample,clockSample,pending,missing,unavailable,unmeasured,measured,current,verified,tail,overlap,navigation,drift}
}
function confirmedTexas(b,n){
 return Number.isSafeInteger(n)&&n>0&&b.pageLinks?.confirmed===n&&b.checked===b.attempted
}
function identifiedPage(b){
 return Array.isArray(b.listingKeys)&&b.listingKeys.length===b.read&&
  b.listingKeys.every(k=>Array.isArray(k)&&k.length===2&&k.every(v=>typeof v==='string'&&v))
}
function hasDays(b){
 return Array.isArray(b.listingDays)&&b.listingDays.length===b.read&&
  b.listingDays.every(d=>typeof d==='string')
}
function hasClocks(b){
 return hasDays(b)&&Array.isArray(b.listingClocks)&&b.listingClocks.length===b.read&&
  b.listingClocks.every(t=>t===''||esbdTime(t))&&b.listingClocks.some(Boolean)
}
function hasLinks(b){
 return hasDays(b)&&Array.isArray(b.listingLinks)&&b.listingLinks.length===b.read&&
  b.listingLinks.every(href=>typeof href==='string')
}
// Private to the in-memory join. Non-fit copies may block a conflicting
// decision, never appear as new matches or leak into /api/coverage.
export const texasChecks=Symbol('Texas checks')
export const texasDepartures=Symbol('Texas warning history')
function reconcileTexas(source,pages,now){
 source.sampleWindow=texasWindow(pages,now)
 source[texasDepartures]=[]
 const keys=new Set(),matches=new Map(),dates=esbdDisputes(),observations=new Map(),epochs=new Map()
 // Resolve same-instant ties by whole screen, independently of shard
 // number. Keep every copy below for conflicts and receipt binding.
 const display=({item:i,checked,key,retained})=>JSON.stringify([
  retained?1:0,esbdLink(i.href)?0:1,i.href,i.due,statusAlert(i.label)?0:1,
  esbdPosting(i.posted,i.due,checked),i.label,esbdTime(i.close)?0:1,key])
 let identified=0
 for(const b of pages){
  const retained=!liveTexas(boardHealth(b,now))
  const checked=Date.parse(b.checked)
  const held=retained&&b.failure&&/^[a-f0-9]{64}$/.test(b.retainedRegisterSha256)&&checked>0&&checked<=now
  const fit=new Map(b.items.map(i=>[esbdKey(i.id,i.buyer),i]))
  function add(id,buyer,due,href,item,returned,time,notice){
   const clock=esbdTime(time??item?.close)
   const key=esbdKey(id,buyer)
   dates.add(id,buyer,due,clock)
   if(!observations.has(key))observations.set(key,new Map())
   const fitDetails=item?[item.label,item.groups,item.posted,item.rev]:null
   const copy=[due||'',href||'',fitDetails,retained,returned||null]
   if(clock||notice)copy.push(clock)
   if(notice&&!item)copy.push(notice)
   const identity=JSON.stringify(copy),copies=observations.get(key)
   if(!copies.has(identity))copies.set(identity,null)
   // A repair clears the failed state. A later outage can retain the
   // same wording again, without any new posting or amendment. Bind
   // the last witnessed capture, never the retry or cooldown time.
   if(held){
    if(!copies.get(identity))copies.set(identity,new Set())
    copies.get(identity).add(b.checked)
   }
  }
  if(identifiedPage(b)){
   identified++
   const links=hasLinks(b),days=hasDays(b),returns=texasReturns(b),timed=hasClocks(b)
   if((b.registerSha256||b.retainedRegisterSha256)&&Array.isArray(b.statusDepartures))
    for(const row of b.statusDepartures)if(Array.isArray(row)&&row.length===4&&
       Number.isSafeInteger(row[3])&&row[3]>0&&row[3]<=Date.parse(b.checked))
     source[texasDepartures].push(row)
   const notices=new Map(),stamps=statusEpochs(b)
   if(links&&(b.registerSha256||b.retainedRegisterSha256)&&Array.isArray(b.listingNotices))
    for(const row of b.listingNotices)if(Array.isArray(row)&&row.length===2&&
       typeof row[1]==='string'&&statusAlert(row[1]))notices.set(row[0],row[1])
   b.listingKeys.forEach(([id,buyer],i)=>{
    const key=esbdKey(id,buyer),item=fit.get(key)
    keys.add(key)
    if(stamps?.has(i)&&(b.registerSha256||b.retainedRegisterSha256)){
     const route=JSON.stringify([key,b.listingLinks[i]])
     if(!epochs.has(route))epochs.set(route,new Set())
     epochs.get(route).add(stamps.get(i))
    }
    const exact=!links||b.listingLinks[i]===item?.href
    if(days)add(id,buyer,b.listingDays[i],links?b.listingLinks[i]:item?.href,exact?item:null,returns?.[i],timed?b.listingClocks[i]:undefined,notices.get(i))
    if(item){
     add(id,buyer,item.due,item.href,item,exact?returns?.[i]:null)
     fit.delete(key)
    }
   })
  }
  for(const item of fit.values())add(item.id,item.buyer,item.due,item.href,item)
  for(const item of b.items){
   const key=esbdKey(item.id,item.buyer)
   const old=matches.get(key)
   const next={item,checked:b.checked,key:b.key,retained}
   if(!old||b.checked>old.checked||b.checked===old.checked&&display(next)<display(old))
    matches.set(key,next)
  }
 }
 // A later duplicate cannot hide a change to an earlier copy.
 // Preserve the original receipt format for a single epoch.
 for(const [route,times] of epochs){
  const sorted=[...times].sort((a,b)=>a-b)
  epochs.set(route,sorted.length===1?sorted[0]:sorted)
 }
 const disputed=dates.conflicts()
 source[texasChecks]=[]
 source.items=[]
 for(const [key,values] of observations){
  const [id,buyer]=JSON.parse(key),days=disputed.get(key)
  const copies=[]
  for(const identity of [...values.keys()].sort()){
   const copy=JSON.parse(identity),stamps=values.get(identity)
   copies.push(copy)
   const [due,href,details,retained,returned,time,notice]=copy
   source[texasChecks].push({id,buyer,due,href,esbdDates:days,esbdTime:time,
    ...(stamps?.size?{retainedAt:[...stamps].sort()}:{}),
    ...(epochs.has(JSON.stringify([key,href]))?{statusEpoch:epochs.get(JSON.stringify([key,href]))}:{}),
    ...(notice||statusAlert(details?.[0])?{statusTitle:notice||details[0]}:{}),
    outsideFilter:details===null,retained,recovered:!!(href&&returned),returned:href&&returned||null})
  }
  const item=matches.get(key)?.item
  if(!item)continue
  // Keep identical healthy repeats on the original single receipt.
  // A shared URL can still carry different revisions or fit evidence.
  // A recovered route must keep its stamp even after all peers leave.
  const compare=copies.length>1||copies.some(([,,,held,returned])=>held||returned)
  source.items.push(days?{...item,esbdDates:days,esbdCopies:copies}:
   compare?{...item,esbdCopies:copies}:item)
 }
 source.pageRows=source.read
 source.identifiedPages=identified
 source.uniqueRows=identified===pages.length?keys.size:null
 if(source.uniqueRows!==null)source.read=source.uniqueRows
}
// Triage common parser symptoms across distinct hosts. Matching byte
// counts do not prove matching content, a shared cause or an access gate.
// Only annotate the opt-in response. Never alter retries or source state.
function parserPeers(boards,now){
 const groups=new Map(),result=new Map()
 for(const b of boards){
  const d=b.diagnostic
  if(b.format!=='civic'||b.failure!=='layout'||d?.page!==1||d.stage!=='parser'||
     d.status!==200||d.media!=='html'||!['none','other','postings','error'].includes(d.title)||
     !Number.isSafeInteger(d.bytes)||d.bytes<=0||!Number.isFinite(Date.parse(b.attempted))||
     Date.parse(b.attempted)>now||now-Date.parse(b.attempted)>48*3600000)continue
  const key=d.title+':'+d.bytes
  if(!groups.has(key))groups.set(key,{hosts:new Set(),keys:[]})
  const group=groups.get(key)
  group.hosts.add(new URL(b.url).hostname)
  group.keys.push(b.key)
 }
 for(const {hosts,keys} of groups.values())if(hosts.size>1)
  for(const key of keys)result.set(key,hosts.size-1)
 return result
}
// New screening and mirror suppression must use the same successful
// observation. Never trust the diagnostic projection as an input.
const stateExchanges=new Set(slots.filter(b=>['az','mnosp','bso','arosp','aloha','ne','vt','jaggaer','pa','in'].includes(b.format)&&
 stateFeeds[b.state]?.includes(b.key)).map(b=>b.key))
const localKeys=new Set(['merrimacknh','county26085','enfieldnh','derrynh','newtonks','randwv','fdlwi','county20103','dovernh','ctdot','ucaar','cassmi'])
export const localRegister=key=>localKeys.has(key)
export const requiresObservation=key=>stateExchanges.has(key)||localRegister(key)
export function combine(boards,now,details=false){
 const sources=new Map()
 // Index pages can fail independently. Match exact copies before version
 // grouping, including retained absences, without exposing a page register.
 const currentMD=new Set(),removedCut=aliasCut(now)
 const signature=i=>JSON.stringify([i.id,i.buyer,i.href,i.label,i.due,i.posted,i.kind,i.groups,i.rev,i.missingSince])
 // A retained revision and a different live revision can share the
 // same URL, lot and date. Bind both before indexVersions picks a row.
 function marked(rows){
  // Secondary keys normalize punctuation and case. Keep one observed
  // row per literal title until the issuer is available in work.plan.
  // Copies of the same dated link never count as separate witnesses.
  const variants=new Map()
  for(const i of rows)if(marylandSubject(i)){
   const key=indexOccurrence(i)
   if(!variants.has(key))variants.set(key,new Map())
   variants.get(key).set(signature(i),i)
  }
  const result=[]
  for(const i of rows){
   if(!marylandSubject(i)){result.push(i);continue}
   const k=indexOccurrence(i),versions=variants.get(k)
   if(!versions)continue
   variants.delete(k)
   const copies=[...versions.keys()].sort()
   const evidence=copies.map(sig=>[sig,currentMD.has(sig)])
   const titles=new Map()
   for(const row of copies.map(sig=>versions.get(sig)).sort((a,b)=>
    Number(!!a.missingSince)-Number(!!b.missingSince)||
    (b.posted||'').localeCompare(a.posted||'')||(b.missingSince||'').localeCompare(a.missingSince||''))){
    if(!titles.has(row.label))titles.set(row.label,{row,dates:new Set()})
    titles.get(row.label).dates.add(row.posted)
   }
   const alternatives=[...titles.values()].map(({row,dates})=>dates.size>1?{...row,indexPostings:[...dates]}:row)
   const unavailable=evidence.some(([,live])=>!live)
   const display=alternatives.find(row=>!row.missingSince)||alternatives[0]
   result.push(evidence.length===1&&!unavailable?i:{...display,
    ...(unavailable?{indexUnavailable:evidence}:{}),
    ...(evidence.length>1?{indexVariants:evidence}:{}),
    ...(alternatives.length>1?{indexTitleCopies:alternatives,indexVariantTitles:copies.map(sig=>versions.get(sig).label)}:{})})
  }
  return result
 }
 const peers=details?parserPeers(boards,now):null
 for(const b of boards){
  const key=b.format==='gc'?'gc':b.format==='tx'?'tx':b.format==='scmore'?'scmore':b.key
  const s=sources.get(key)||{name:key==='scmore'?'SCBO · additional categories':key==='nywide'?'NYC · services and construction':b.name,key,items:[],read:0,checked:b.checked,limited:b.limited,status:'updated',pages:0,
   url:b.site|| (b.format==='gc'?'https://www.governmentcontracts.us/government-contracts/':b.format==='scmore'?'https://scbo.sc.gov/online-edition':b.format==='nywide'?'https://data.cityofnewyork.us/d/dg92-zbpx':b.format==='tx'?'https://www.txsmartbuy.gov/esbd':b.url),missing:{items:[],overflow:0},changes:[],refreshed:0}
  if(b.format==='countyPage')s.pageWatch={changed:b.pageChanged||null}
  const health=boardHealth(b,now)
  if(details&&stateRecovery(b,b)&&health.nextCheck)s.recoveryOrder='first eligible platform visit'
  // A legacy parser failure has no sub-check. Do not infer one
  // from another host's response size, title or retained notices.
  if(details&&b.format==='civic'&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200&&(b.countedGrid||b.civicCheck))
   s.civicCheck=civicReason(b.civicCheck)
  if(details&&cumberlandCode(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.rssCheck=rssReason(b.rssCheck)
  if(details&&washGrid(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===2&&b.diagnostic.status===200)s.washCheck=washReason(b.washCheck)
  if(details&&leeGrid(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===2&&b.diagnostic.status===200)s.ionCheck=ionReason(b.ionCheck)
  if(details&&b.westchesterCheck&&westchesterCode(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.westchesterCheck=westchesterReason(b.westchesterCheck)
  if(details&&b.sedgwickCheck&&sedgwickCode(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.sedgwickCheck=sedgwickReason(b.sedgwickCheck)
  if(details&&b.key==='az'&&b.format==='az'&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.azCheck=azReason(b.azCheck)
  if(details&&b.websCheck&&websBoard(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200){
   s.websCheck=websReason(b.websCheck)
   if(s.websCheck==='notice fields'&&websIssue(b.websField))s.websField=b.websField
  }
  if(details&&b.summitOhioCheck&&summitOhioCode(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.summitOhioCheck=summitOhioReason(b.summitOhioCheck)
  if(details&&b.openCheck&&openCode(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.openCheck=openReason(b.openCheck)
  if(details&&b.clarkCheck&&clarkCode(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.clarkCheck=clarkReason(b.clarkCheck)
  if(details&&skagitCode(b)&&b.failure==='layout'&&b.diagnostic?.stage==='parser'&&
     b.diagnostic.page===1&&b.diagnostic.status===200)s.skagitCheck=skagitReason(b.skagitCheck)
  if(peers?.has(b.key))s.parserPeers={otherHosts:peers.get(b.key),windowHours:48,match:'Civic HTML title class and byte count'}
  if(b.pendingScope)health.condition='initial'
  if(metroBoard(b)&&b.metroRows&&!b.unchanged&&!b.failure)s.metroRows=b.metroRows
  if(b.scopeSource)s.scopeSource=b.scopeSource
  if(b.officeScope){s.officeScope=b.officeScope;s.name=b.name+' · '+b.officeScope}
  if(b.format==='ocean')s.subjectReview={limit:1,scope:'directory only',...(health.condition==='current'&&b.subjectReview||{status:'pending'})}
  if(washGrid(b)&&b.failure&&b.checked&&b.savedGridAt===b.checked)s[savedWashington]=true
  if(b.referral){s.referral=b.referral;s.originVerified=b.confirmedUrl===b.url}
  // Opt-in coverage observations. A group timestamp cannot establish
  // which pages refreshed. Keep the source paths, validators and rows out.
  if(details&&portalPair(b)){
   // Report what was stored, not whether a future 304 will be usable.
   // No raw validator or evidence digest leaves the shard projection.
   const checked=!b.failure&&!!b.attempted&&b.checked===b.attempted
   const validatorBound=checked&&validTag(b.etag)&&/^[a-f0-9]{64}$/.test(b.portalPairSha256)
   s.portalCapture={validatorBound,retrieval:b.failure?'retained':!checked?'initial':
    !b.unchanged?'downloaded':validatorBound?'revalidated':'unwitnessed'}
   if(eventCounts(b)){
    const e=b.eventGrid
    s.portalCapture.uniqueEvents=null
    if(checked&&health.condition==='current'&&b.filterVersion===eventVersion(b)&&(!b.unchanged||validatorBound)&&
       Number.isSafeInteger(e?.uniqueEvents)&&e.uniqueEvents>=b.read&&b.read>0&&
       Number.isSafeInteger(e.repeatedEvents)&&e.repeatedEvents>=0&&e.uniqueEvents+e.repeatedEvents<=(utahGrid(b)?1000:b.format==='in'||b.format==='ne'?500:b.format==='vt'?50:100)){
     s.portalCapture.uniqueEvents=e.uniqueEvents
     s.portalCapture.repeatedEvents=e.repeatedEvents
    }
   }
  }
  if(details&&b.key==='syndication'){
   const paired=!b.failure&&b.checked===b.attempted&&/^[a-f0-9]{64}$/.test(b.secondarySha256)
   s.secondaryCapture={archivePending:!!b.failure&&b.archivePending===true,retrieval:b.failure?'retained':!paired?'unwitnessed':
    b.unchanged?'revalidated':'downloaded',validatorBound:paired&&validTag(b.etag)}
  }
  if(details&&['gc','tx','scmore'].includes(b.format)){
   const observation={key:b.key,health,read:b.read}
   if(b.format==='gc'){
    // Count active work warnings only. Exact (path, code) pairs
    // can outnumber paths and cannot be derived from directory gaps.
    const paths=new Set(),exact=new Set()
    for(const [path,until,code] of b.missing?.mdGaps||[]){
     if(!Number.isSafeInteger(until)||until<=now||typeof path!=='string'||!/^\d+$/.test(path))continue
     paths.add(path)
     if(typeof code==='string'&&/^\d{7}$/.test(code))exact.add(JSON.stringify([path,code]))
    }
    observation.workGaps={paths:paths.size,exact:exact.size}
    // Stored pairing only, never a claim about the current origin
    // or a successful revalidation at the next scheduled dispatch.
    observation.warningRecoveryPending=!!b.failure&&b.warningRecoveryPending===true
    observation.warningProofStored=/^[a-f0-9]{64}$/.test(b.warningSha256)
    observation.validatorBound=!!b.indexPairSha256&&validTag(b.etag)&&
     !b.failure&&b.checked===b.attempted&&/^[a-f0-9]{64}$/.test(b.indexPairSha256)
   }
   if(b.format==='tx'){
    observation.page=pageNumber(b)
    const live=liveTexas(health)
    const linked=b.pageLinks?.highest
    observation.confirmed=live&&confirmedTexas(b,observation.page)
    if(observation.confirmed)observation.retrieval=b.unchanged?'revalidated':'downloaded'
    observation.identified=live&&identifiedPage(b)
    observation.measured=live&&Number.isSafeInteger(b.listed)&&b.listed>0&&b.listed>=b.read
    observation.navigation=live&&(linked===null||Number.isSafeInteger(linked)&&linked>0&&linked<100000)
   }
   ;(s.observations??=[]).push(observation)
  }
  if(!s.health)s.health={...health}
  else{
   const h=s.health
   if(health.nextCheck&&(!h.nextCheck||health.nextCheck<h.nextCheck))h.nextCheck=health.nextCheck
   if(health.lastSuccess<h.lastSuccess)h.lastSuccess=health.lastSuccess
   if(health.lastAttempt&&(!h.lastAttempt||health.lastAttempt>h.lastAttempt))h.lastAttempt=health.lastAttempt
   h.stale||=health.stale
   h.failures+=health.failures
   h.manualHold||=health.manualHold
   if(health.retryAt&&(!h.retryAt||health.retryAt>h.retryAt))h.retryAt=health.retryAt
   if(health.condition!==h.condition)h.condition='mixed'
  }
  // Report actual page outcomes separately from listing volume. An empty
  // and a nonempty page can both be fresh and successfully monitored.
  const counts=s.pageConditions??={}
  counts[health.condition]=(counts[health.condition]||0)+1
  if(b.failure)(s.failuresByPage??=[]).push({key:b.key,...health,diagnostic:b.diagnostic})
  s.pages++
  if(b.attempted&&!b.failure&&!b.pendingScope)s.refreshed++
  if(b.failure){s.status='failed';s.error=b.failure}
  else if(health.stale&&s.status==='updated')s.status='stale'
  if(b.checked<s.checked)s.checked=b.checked
  s.read+=b.read
  // Re-evaluate expiry even on a stored page that missed its refresh.
  // Merge evidence before variant and outage binding, without emitting
  // a second job when another page still has the same posting.
  const missing=key==='gc'?[...(b.missing?.items||[]),...(b.missing?.mdHistory||[])].filter(i=>
   !retiredAlias(i,now)||i.missingSince.slice(0,10)>=removedCut):b.missing?.items||[]
  if(key==='gc'&&!health.manualHold&&!health.stale&&
     (health.condition==='current'||health.condition==='empty')){
   for(const row of [...b.items,...missing])
    if(marylandSubject(row)&&(row.missingSince||health.condition==='current'))currentMD.add(signature(row))
  }
  if(b.format==='bonfire'&&b.missing?.bfTimes){
   const times=bonfireTimes(b)
   for(const i of b.items)s.items.push(times.has(i.href)?{...i,bonfireAt:times.get(i.href)}:i)
  }else s.items.push(...b.items)
  // A code can be seen on several search pages. Track where its latest
  // change was observed without treating it as an issuer amendment.
  if(key==='gc')for(const change of b.changes||[])s.changes.push({...change,indexPage:b.key})
  else s.changes.push(...(b.changes||[]))
  if(key==='syndication'&&b.missing?.aliasNotices)s[aliasNotices]=b.missing.aliasNotices
  if(b.missing?.buyerTimes&&(key==='syndication'||['topeka','campbellKy','okdot'].includes(b.format)||countyIonCode(b)))s[buyerTimes]=snapshotTimes(b)
  s.missing.items.push(...missing)
  if(key==='gc')for(const [path,until,code] of b.missing?.mdGaps||[]){
   if(!Number.isSafeInteger(until)||until<=now||typeof path!=='string'||!/^\d+$/.test(path))continue
   const gaps=s.missing.mdGaps??=new Map()
   const href='https://www.governmentcontracts.us/government-contracts/opportunity-details/'+path+'.htm'
   gaps.set(href,Math.max(gaps.get(href)||0,until))
   if(typeof code==='string'&&/^\d{7}$/.test(code)){
    const codes=s.missing.mdGapCodes??=new Map()
    const key=JSON.stringify([href,code])
    codes.set(key,Math.max(codes.get(key)||0,until))
   }
  }
  if(b.format==='bonfire'||washGrid(b)){
   if(b.missing?.statusOnly)s.missing.statusOnly=b.missing.statusOnly
   if(b.missing?.statusNotices)s.missing.statusNotices=b.missing.statusNotices
   if(b.missing?.outsideScreen)s.missing.outsideScreen=b.missing.outsideScreen
   if(washGrid(b)&&b.missing?.roleChanges)s.missing.roleChanges=b.missing.roleChanges
  }
  s.missing.overflow+=b.missing?.overflow||0
  sources.set(key,s)
 }
 for(const s of sources.values()){
  if(s.health.condition==='mixed'&&Object.keys(s.pageConditions).every(k=>k==='empty'||k==='current'))s.health.condition='current'
  if(details&&requiresObservation(s.key))s.freshForScreening=currentRegister(s)
  s.changes.sort((a,b)=>b.at.localeCompare(a.at))
  if(s.key==='gc'){
   // A surviving normalized hit only supersedes an absence with
   // identical wording. Keep other spellings as evidence on that link,
   // without letting them replace the live title in the public feed.
   const current=currentIndexRows(s.items),visible=new Map(),absent=[]
   for(const row of current)if(marylandSubject(row)){
    const key=indexOccurrence(row)
    if(!visible.has(key))visible.set(key,new Map())
    const names=visible.get(key)
    if(!names.has(row.label))names.set(row.label,new Set())
    names.get(row.label).add(row.posted||'')
   }
   for(const row of s.missing.items){
    const names=marylandSubject(row)&&visible.get(indexOccurrence(row))
    if(!names)absent.push(row)
    // Only the same literal posting day can retire an absence on
    // another page. An earlier day may be the sole evidence of an
    // overlap with a now-elapsed county notice. Never display a
    // retained day instead of a live one for that title (see marked).
    else if(!names.get(row.label)?.has(row.posted||''))current.push(row)
   }
   s.items=indexVersions(marked(current)).sort((a,b)=>(a.posted||'').localeCompare(b.posted||''))
   // A live supplemental link can be embedded in another version
   // group on any state's page. Continue to suppress repeat absences.
   const supplements=new Set()
   const occurrence=i=>JSON.stringify([secondaryKey(i),i.href])
   for(const i of s.items)for(const v of i.indexVersions||[])supplements.add(occurrence({...i,...v}))
   s.missing.items=marked(absent.filter(i=>!supplements.has(occurrence(i))))
  }
  if(s.key==='tx')reconcileTexas(s,boards.filter(b=>b.format==='tx'),now)
  else if(s.key==='gc')s.items=collapseIndex(s.items)
  else s.items=[...new Map(s.items.map(i=>[listingIdentity(i),i])).values()]
 }
 return [...sources.values()]
}
// Only detailed coverage needs a per-page join with the separate directory
// read. Counts and overlap cannot distinguish two equally sized pages that
// trade unique listings. Bind the active set to its observation, without
// publishing identifiers, validators or removal history in coverage.
export async function detailedCoverage(boards,now){
 const sources=combine(boards,now,true)
 const tx=sources.find(s=>s.key==='tx')
 if(!tx)return sources
 const pages=new Map(boards.filter(b=>b.format==='tx').map(b=>[b.key,b]))
 const encoder=new TextEncoder()
 const copies=new Map()
 await Promise.all(tx.observations.map(async o=>{
  if(!o.identified)return
  const b=pages.get(o.key)
  const keys=b.listingKeys.map(pair=>JSON.stringify(pair)).sort()
  o.registerSha256=b.registerSha256??null
  // Count page-local evidence, not events or issuer amendments. Make
  // the migration from code-only alerts observable without exposing IDs.
  const alerts=texasChanges(b,b.changes||[],0)
  // Distinguish zero recoveries on a linked sample from a page
  // where no current paired evidence could support a return.
  const paired=tx.sampleWindow.deadlineSample.pages.includes(o.page)&&hasLinks(b)
  o.linkedRows=paired?b.listingLinks.filter(Boolean).length:null
  const stamps=paired?texasReturns(b):undefined
  o.recoveredLinks=stamps?.filter(Boolean).length||0
  // Count returned fit routes separately from directory-only evidence.
  // These are page observations, never distinct bids or approvals.
  if(paired){
   const fit=new Set(b.items.map(i=>JSON.stringify([i.id,i.buyer,i.href])))
   const matches=b.listingKeys.map(([id,buyer],i)=>!!b.listingLinks[i]&&
    fit.has(JSON.stringify([id,buyer,b.listingLinks[i]])))
   o.offFilterNotices=b.listingNotices?.length||0
   o.linkedFit=matches.filter(Boolean).length
   o.recoveredFit=matches.filter((match,i)=>match&&stamps?.[i]).length
  }
  o.returnStorage=!paired?null:!o.recoveredLinks?'none':
   b.linkedAt?'linked':b.returnAll?'all':b.returnSome?'mask':'rows'
  o.changeEvidence={
   routes:alerts.reduce((n,a)=>n+(a.routes?.length||0),0),
   legacyCodes:new Set(alerts.filter(a=>!a.routes).flatMap(a=>[...a.added,...a.revised])).size
  }
  if(tx.sampleWindow.deadlineSample.pages.includes(o.page)){
   // A page with no clock can still be a copy of a timed notice.
   // Count exact dated groups, not pairs or page appearances.
   const timedPage=hasClocks(b),links=hasLinks(b)
   // A zero on a paired page is different from a missing observation.
   // Count all rows to expose loss of non-fit times on sparse pages.
   const fits=b.items.map(i=>esbdKey(i.id,i.buyer)).sort()
   const screened=new Set(fits)
   o.timedRows=timedPage?b.listingClocks.filter(Boolean).length:0
   b.listingKeys.forEach(([id,buyer],i)=>{
    const day=b.listingDays[i]
    if(!day)return
    const key=JSON.stringify([id,buyer,day])
    if(!copies.has(key))copies.set(key,{count:0,fit:0,unknown:false,times:new Set(),fitTimes:null})
    const group=copies.get(key)
    group.count++
    const fit=screened.has(esbdKey(id,buyer))
    if(fit)group.fit++
    if(timedPage&&b.listingClocks[i]){
     group.times.add(b.listingClocks[i])
     const route=links?b.listingLinks[i]:''
     if(!route)group.missingRoute=true
     else (group.routes??=new Set()).add(route)
     if(fit)(group.fitTimes??=new Set()).add(b.listingClocks[i])
    }
    else group.unknown=true
   })
   if(timedPage){
    const timed=b.listingKeys.map(([id,buyer],i)=>
     JSON.stringify([id,buyer,b.listingDays[i],b.listingClocks[i]])).sort()
    // This count is independent of link recovery. Only credit a fit
    // that retained the same agency, code, calendar day and clock.
    const matches=new Set(timed)
    o.timedFit=b.items.filter(r=>esbdTime(r.close)&&
     matches.has(JSON.stringify([r.id,r.buyer,r.due||'',r.close]))).length
    const bytes=encoder.encode(JSON.stringify(['esbd-clock-v1',b.key,b.checked,timed]))
    const digest=await crypto.subtle.digest('SHA-256',bytes)
    o.clockSha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
   }
   const rows=b.listingKeys.map(([id,buyer],i)=>
    JSON.stringify([id,buyer,b.listingDays[i],links?b.listingLinks[i]:null])).sort()
   const proof=JSON.stringify(['esbd-dates-v1',b.key,b.checked,links,rows])
   // A fit count alone cannot distinguish same-sized swaps. Bind
   // the exact screening subset, even before link projections exist.
   const fitProof=JSON.stringify(['esbd-fit-v1',b.key,b.checked,fits])
   const fitHash=await crypto.subtle.digest('SHA-256',encoder.encode(fitProof))
   o.fitSha256=Array.from(new Uint8Array(fitHash),n=>n.toString(16).padStart(2,'0')).join('')
   o.deadlineLinks=links
   const hash=await crypto.subtle.digest('SHA-256',encoder.encode(proof))
   o.deadlineSha256=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
  }
  const data=JSON.stringify(['esbd-v2',b.key,o.page,b.checked,o.retrieval??null,keys,o.registerSha256])
  const digest=await crypto.subtle.digest('SHA-256',encoder.encode(data))
  o.identitySha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
 }))
 if(tx.sampleWindow.deadlineSample.pages.length){
  const overlap={untimed:0,partial:0,complete:0,partialConflicts:0,completeConflicts:0}
  // A non-fit copy can be the only reason for a time dispute.
  // Measure the active sample independently of retained work alerts.
  const mixed={groups:0,incomplete:0,conflicts:0,nonFitRequired:0}
  // Only timed observations can supply a route for a disagreement.
  // A third untimed listing cannot fill a missing link on either side.
  const clockRoutes={same:0,different:0,missing:0}
  for(const {count,fit,unknown,times,fitTimes,routes,missingRoute} of copies.values()){
   if(count<2)continue
   if(times.size>1)clockRoutes[missingRoute?'missing':routes.size>1?'different':'same']++
   if(fit&&fit<count){
    mixed.groups++
    if(unknown)mixed.incomplete++
    if(times.size>1){
     mixed.conflicts++
     if(!fitTimes||fitTimes.size<2)mixed.nonFitRequired++
    }
   }
   if(!times.size){overlap.untimed++;continue}
   overlap[unknown?'partial':'complete']++
   if(times.size>1)overlap[unknown?'partialConflicts':'completeConflicts']++
  }
  tx.sampleWindow.clockRoutes=clockRoutes
  tx.sampleWindow.clockOverlap=overlap
  tx.sampleWindow.mixedClocks=mixed
 }
 return sources
}
export async function network(env,details=false){
 const results=await Promise.allSettled(Array.from({length:shards},(_,i)=>group(env,i,false)))
 const boards=[]
 for(let i=0;i<shards;i++){
  const r=results[i]
  if(r.status==='fulfilled')boards.push(...r.value)
  else for(const b of slots)if(b.shard===i)boards.push({...b,failure:r.reason?.message==='unexpected snapshot'?'version mismatch':'storage unavailable'})
 }
 return details?detailedCoverage(boards,Date.now()):combine(boards,Date.now())
}

// Return just one shard so a slow client never pins all retained directories.
export async function boardDirectory(env,i){
 try{
  const stub=env.REVIEW_LOG.getByName('notice-batches-v2-'+i)
  const res=await stub.fetch('https://boards.internal/'+i+'?directory',{method:'GET'})
  if(!res.ok){await res.body?.cancel();return null}
  const data=await res.json()
  if(data.shard===i&&data.updates&&typeof data.updates==='object'&&!Array.isArray(data.updates))return data.updates
 }catch{}
 return null
}

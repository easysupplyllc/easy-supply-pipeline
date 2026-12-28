// Linked from the county Bids & RFPs page. Publication is not a closing
// date. Never follow the feed's HTTP links or fetch embedded objects.
import {eastern} from './markets.js'
const host='www.cumberlandcountynj.gov'
export const cumberlandUrl='https://'+host+'/qcontent/NewsFeed.ashx?ChanID=3128'
export function cumberlandCode(b){
 if(b.key==='county34011'&&b.fips==='34011'&&b.state==='NJ'&&b.name==='Cumberland County, NJ · Published bid notices'&&
    b.url===cumberlandUrl&&b.format==='cumberlandNj'&&b.limited===true)return b.fips
}
// Only these labels may leave the parser. Keep XML and issuer text
// out of failures, including when a later item invalidates earlier rows.
// Each pattern still rejects the whole refresh. Distinguish procurement
// wording from markup drift without inferring status or exposing a title.
// Keep the legacy label for old failures and untrusted text.
const exclusions=[
 ['bid scope',/www\.|ignore |instructions|prompt|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i],
 ['entity encoding',/&(?!amp;)/i],
 ['issuer wording',/school district|board of education/i],
 ['sole source wording',/sole source/i],
 ['status wording',/cancel|award|withdraw|reopen|postpon/i],
 ['revision wording',/revis|addend/i],
 ['extension wording',/extension/i]
]
const checks=new Set([...exclusions.map(([reason])=>reason),'channel','item boundary','item fields','duplicate reference',
 'publication date','publication order','bid title','duplicate code','bid year',
 'file reference','file markup','no recent bids'])
export const rssReason=value=>checks.has(value)?value:'unclassified'
export class CumberlandLayout extends Error{
 constructor(reason){
  super('layout')
  this.check=rssReason(reason)
 }
}
function check(reason,ok){if(!ok)throw new CumberlandLayout(reason)}
function published(value){
 check('publication date',/^[A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} 20\d\d 00:00:00 -0[45]00$/.test(value))
 const time=Date.parse(value)
 check('publication date',Number.isFinite(time))
 const stamp=new Date(time).toISOString()
 check('publication date',new Date(Date.parse(stamp.slice(0,10))).toUTCString().slice(0,25)===value.slice(0,25)&&
  eastern(stamp).slice(11,16)==='00:00')
 return stamp.slice(0,10)
}
const prefix='<?xml version="1.0" encoding="utf-8"?> <rss version="2.0"> <channel> '+
 '<title>Bids &amp; RFP\'s</title> <description>Cumberland County, NJ Feed Item</description> '+
 '<link>http://'+host+'/</link> <generator>Argotic Syndication Framework, http://www.codeplex.com/argotic</generator> '+
 '<docs>http://www.rssboard.org/rss-specification</docs> '
function noticeFile(body,id){
 const path=/^&lt;object height="750" width="585" data="(https:\/\/www\.cumberlandcountynj\.gov\/filestorage\/22641\/22643\/24603\/43545\/([A-Za-z0-9_-]{6,115}\.pdf))"/.exec(body)
 check('file reference',path&&path[2].startsWith(id+'_Bid_')&&path[2].endsWith('_PN.pdf')&&!/cancel|award|withdraw|extend|revis|addend|postpon/i.test(path[2]))
 const file=path[1]
 check('file markup',body==='&lt;object height="750" width="585" data="'+file+'"&gt; '+
  '&lt;embed src="'+file+'" original="" attribute="src" originalpath="'+file+'" width="585" height="750"&gt; Error: Embedded data could not be displayed. &lt;/object&gt; '+
  '&lt;hr&gt; &lt;p align="justify"&gt;Click &lt;a href="'+file+'" target="_blank"&gt;HERE&lt;/a&gt; To Open The Public Notice In A New Window.&lt;/p&gt;')
 return path[2]
}
export function cumberlandNj(b,xml,add,at){
 check('channel',cumberlandCode(b))
 const today=eastern(at).slice(0,10)
 const chunks=xml.trim().replace(/\s+/g,' ').split('<item> ')
 check('channel',chunks.shift()===prefix&&chunks.length>0&&chunks.length<=60)
 const ids=new Set(),refs=new Set(),rows=[]
 let last=today
 for(const [i,chunk] of chunks.entries()){
  const suffix=i===chunks.length-1?' </item> </channel> </rss>':' </item> '
  check('item boundary',chunk.endsWith(suffix))
  const m=/^<title>([^<>]{1,165})<\/title> <description>([^<>]{1,8000})<\/description> <link>(http:\/\/www\.cumberlandcountynj\.gov\/qcontent\/NewsFeed\.aspx\?FeedID=([1-9]\d{3,7}))<\/link> <pubDate>([^<>]+)<\/pubDate> <guid isPermaLink="true">\3<\/guid>$/.exec(chunk.slice(0,-suffix.length))
  check('item fields',m)
  check('duplicate reference',!refs.has(m[4]))
  refs.add(m[4])
  const posted=published(m[5])
  check('publication order',posted<=last)
  last=posted
  if(/^(?:Notice of Intent to Award a Contract under National Cooperative Purchasing Agreement for |Professional Services Awarded at the )/.test(m[1]))continue
  const bid=/^Bid (\d\d-\d\d) ([A-Za-z0-9][A-Za-z0-9 ,.'()&;-]{2,145})$/.exec(m[1])
  check('bid title',bid)
  check('duplicate code',!ids.has(bid[1]))
  check('bid year',bid[1].startsWith(posted.slice(2,4)))
  for(const [reason,pattern] of exclusions)check(reason,!pattern.test(bid[2]))
  ids.add(bid[1])
  const rev=noticeFile(m[2],bid[1])
  if(Date.parse(today)-Date.parse(posted)<=30*86400000)
   rows.push([bid[1],bid[2],null,'/bids/?FeedID='+m[4],b.name,posted,rev])
 }
 check('no recent bids',rows.length)
 for(const row of rows)add(...row)
}

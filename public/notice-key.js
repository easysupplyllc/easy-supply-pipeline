// Apply only when an exact identifier, jurisdiction and deadline agree.
export function noticeKey(id,state,due,label){
 const key=String(id||'').toUpperCase().replace(/^(?:IFB|RFP|RFQ|RFB)\s+#?/,'').replace(/[^A-Z0-9]/g,'')
 // A four-digit number alone can refer to unrelated buyers. Require a matching title too.
 if(key.length===4&&/^\d+$/.test(key)&&state&&state!=='US'&&due&&label){
  const title=label.replace(/\s*\(\d{4}\)\s*$/,'').toLowerCase().replace(/[^a-z0-9]/g,'')
  if(title.length>=15)return [state,key,due,title].join('|')
 }
 return state&&state!=='US'&&key.length>=5&&due&&/\d/.test(key)?[state,key,due].join('|'):null
}

// CivicEngage numbers may be reused for several independently closing lots.
// The detail route, unlike a landing page, identifies the individual posting.
export function civicPosting(url){
 return /^https:\/\/[^/?#]+\/bids\.aspx\?bidID=\d+$/i.test(url)?url:''
}
export function listingIdentity(i){
 const key=[i.event||i.id,i.buyer]
 const posting=civicPosting(i.href)
 if(posting)key.push(posting)
 return JSON.stringify(key)
}

const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
export function compatibleBuyer(item,project){
 const links=project.links?.map(l=>l.url)||[project.url]
 const {buyer,href,due}=item
 // Never attach a neighboring posting to the tracked lot just by number.
 if(civicPosting(href)&&!links.includes(href))return false
 if(href&&links.includes(href)&&norm(item.event||item.id)===norm(project.code))return true
 if(!buyer||!project.agency)return true
 const agency=norm(project.agency),name=norm(buyer.replace(/ · (?:JAGGAER|Bonfire|IonWave)$/i,''))
 if(!agency||!name)return false
 if(name===agency||agency===name+norm(item.state))return true
 if(item.state&&name.endsWith('countypurchasing')&&agency===name.slice(0,-10)+norm(item.state))return true
 if(/ · verify issuer$/.test(buyer)){
  // A secondary index can only flag a possible match. Preserve known updated
  // deadlines for manual recheck. Do not use it to attach a different state.
  return /\b[A-Z]{2}$/.test(project.agency)&&item.state&&item.state!=='US'?
   project.agency.endsWith(' '+item.state):true
 }
 if(href?.includes('#')&&links.includes(href.split('#')[0])&&norm(href.split('#')[1])===norm(project.code))return true
 if(due!==project.due?.slice(0,10))return false
 // Verified Texas member alias. Do not generalize from the code or day.
 return name==='texasagencye0920'&&agency==='region7esc'&&norm(project.code)==='main2729'
}

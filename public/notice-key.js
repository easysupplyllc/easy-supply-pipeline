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

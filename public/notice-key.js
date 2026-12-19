// Apply only when an exact identifier, jurisdiction and deadline agree.
export function noticeKey(id,state,due){
 const key=String(id||'').toUpperCase().replace(/^(?:IFB|RFP|RFQ|RFB)\s+#?/,'').replace(/[^A-Z0-9]/g,'')
 return state&&state!=='US'&&key.length>=5&&due&&/\d/.test(key)?[state,key,due].join('|'):null
}

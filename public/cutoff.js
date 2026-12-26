// Tracker timestamps are Eastern civil times. Test both modern offsets
// against the zone rules. Neither a gap nor a fold identifies one instant.
const zone=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',
 day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
function display(t){
 const p=Object.fromEntries(zone.formatToParts(t).map(x=>[x.type,x.value]))
 return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second
}
const resolved=new Map()
export function easternCutoff(value){
 if(typeof value!=='string')return null
 const parts=/^(20\d\d-\d\d-\d\dT\d\d:\d\d(?::\d\d)?)(-0[45]:00)?$/.exec(value)
 if(!parts)return null
 if(resolved.has(value))return resolved.get(value)
 // An explicit offset corroborates a unique ET wall time. It cannot
 // disambiguate a fold or convert an unrelated zone to Eastern.
 const [,local,offset]=parts
 const wall=local.length===16?local+':00':local
 const instants=['-04:00','-05:00'].map(offset=>Date.parse(wall+offset))
  .filter(t=>Number.isFinite(t)&&display(t)===wall)
 const result=instants.length===1&&(!offset||Date.parse(wall+offset)===instants[0])?instants[0]:null
 if(resolved.size>=1024)resolved.clear()
 resolved.set(value,result)
 return result
}
export function beforeCutoff(value,at=Date.now()){
 const end=easternCutoff(value)
 return end!==null&&at<end
}
export function cutoffClock(value){
 if(easternCutoff(value)===null)return 'Verify time'
 const hour=Number(value.slice(11,13))
 const suffix=value.slice(13).replace(/-0[45]:00$/,'').replace(/^(:\d\d):00$/,'$1')
 return (hour%12||12)+(suffix===':00'?'':suffix)+(hour<12?' AM':' PM')
}

// Archive only confirmed past bid-receipt deadlines, keeping prior outcomes.
// A verified future extension restores the prior stage; uncertain clocks stay visible.
export function expiredBid(p,at=Date.now()){
 if(p.uncertain||!['Research hold','Active review','Ready to decide','Sourcing','Preparing','Do not pursue'].includes(p.stage))return false
 const end=easternCutoff(p.due)
 return end!==null&&at>=end
}

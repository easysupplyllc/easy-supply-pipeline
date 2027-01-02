import {easternCutoff} from './cutoff.js'

export const indianaBoard='https://www.in.gov/idoa/procurement/current-business-opportunities/'
// IDOA assigns a single event number across agencies. A corrected
// department on that same board must not leave a second missing job.
export const indianaEvent=({id,href})=>href===indianaBoard&&typeof id==='string'&&/^\d{15}$/.test(id)
// The response cell labels its own time. Preserve seconds, and confirm
// the printed offset against Eastern rules before using it for expiry.
export function indianaClock({id,href,due,close}){
 if(!indianaEvent({id,href})||!/^20\d\d-\d\d-\d\d$/.test(due))return
 const m=/^(1[0-2]|[1-9])(:[0-5]\d:[0-5]\d) ([AP]M) (EST|EDT)$/.exec(close)
 if(!m)return
 const hour=String(+m[1]%12+(m[3]==='PM'?12:0)).padStart(2,'0')
 const end=easternCutoff(due+'T'+hour+m[2]+(m[4]==='EDT'?'-04:00':'-05:00'))
 return {local:due+' '+close,utc:end===null?null:new Date(end).toISOString(),verify:true}
}

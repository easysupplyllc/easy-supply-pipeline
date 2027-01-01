// The WEBS parser prepends a dated amendment banner in the directory
// only. Admit precisely that presentation difference on the same route.
// The date cannot establish that a particular amendment was reviewed.
export function websBanner(job,card){
 if(job.feed!=='wa'||job.buyer!=='Washington WEBS'||card.source!==job.buyer||
    !/^WA-\d+$/.test(job.id)||job.href!=='https://pr-webs-vendor.des.wa.gov/Search_BidDetails.aspx?ID='+job.id.slice(3)||
    !job.label||!Number.isFinite(Date.parse(card.checked)))return false
 const m=/^Amended (20\d\d-\d\d-\d\d) · (.+)$/.exec(card.label)
 if(!m||m[2]!==job.label||!Number.isFinite(Date.parse(m[1]))||!new Date(m[1]).toISOString().startsWith(m[1]))return false
 return m[1]<=new Date(card.checked).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'})
}

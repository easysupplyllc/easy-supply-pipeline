// Geography is not necessarily a buyer. Keep these searches out of direct
// portal metrics, even when an exact name appears in a provider's URL.
import {countyStructure,planningGaps} from '../public/county-offices.js'
export function searchAreas(state,list){
 const rows=list.map(([code,name])=>({code,name,status:'gap'}))
 const omit=countyStructure(state,rows)||planningGaps(state,rows)
 const skip=new Set(omit?.areas.map(x=>x.code))
 return rows.filter(x=>!skip.has(x.code)).map(x=>({...x,state}))
}
export const indexes={
 national:'https://bidauthor.com/sitemap-pages/open_bid-1.xml',
 county:'https://www.faircounty.com/sitemaps/bids.xml'
}

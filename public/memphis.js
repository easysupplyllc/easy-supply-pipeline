// One shared listing URL carries many solicitations. Neither a shared
// landing page nor the numeric part of a reference identifies a project.
export const mataUrl='https://www.matatransit.com/doing-business/'
export const mataBuyer='Memphis Area Transit Authority'
export function mataRecord({id,href,buyer},records){
 if(href!==mataUrl||buyer!==mataBuyer||!/^(?:RFP|IFB) \d{6}[A-Z]{2}$/.test(id))return
 const matches=records.filter(p=>(p.code===id||p.code===id.slice(4))&&
  [mataBuyer,'Memphis MATA'].includes(p.agency)&&
  (p.url===href||p.links?.some(x=>x.url===href)||
   p.url?.startsWith('https://www.matatransit.com/assets/2/6/'+id.replace(' ','_')+'_')))
 if(matches.length===1)return matches[0]
}

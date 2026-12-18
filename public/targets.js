// Unit ceilings are floored to cents at both boundaries. Only inputs from the user
// or a historical public record are used. A benchmark is never a current offer.
export const settings={margin:50,discount:20}
export const floorCent=value=>Math.floor(value*100+1e-8)/100
export function pricePlan(reference,discount=settings.discount,margin=settings.margin){
 if(![reference,discount,margin].every(Number.isFinite)||reference<=0||discount<0||discount>=100||margin<0||margin>=100)return null
 const sale=floorCent(reference*(1-discount/100))
 const cost=floorCent(sale*(1-margin/100))
 return {sale,cost}
}

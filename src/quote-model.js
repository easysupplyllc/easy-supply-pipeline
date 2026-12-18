// Only explicitly verified numeric, USD pricing inputs, keyed by specification and revision.
// No arbitrary notes or attachment content goes to the public calculation.
import {pricePlan,floorCent} from '../public/targets.js'
const number=(n,low=0,high=1e9)=>Number.isFinite(n)&&n>=low&&n<=high
const code=s=>typeof s==='string'&&/^[A-Z0-9_-]{1,40}$/.test(s)
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
export function portfolio(input,records,today,holds=new Set(),localTime=today){
 if(!Array.isArray(input))return []
 const rows=[],seen=new Set()
 for(const q of input){
  if(!q||!code(q.spec)||!code(q.unit)||!Array.isArray(q.buyers))continue
  for(const b of q.buyers){
   const p=records.find(r=>r.id===b?.id)
   if(!p||!code(b.line)||!['Research hold','Preparing','Sourcing','Active review'].includes(p.stage)||p.parked)continue
   const row={id:p.id,spec:q.spec,unit:q.unit,line:b.line,status:'Verify inputs'}
   const key=[p.id,b.line].join('/')
   rows.push(row)
   if(seen.has(key)){
    for(const x of rows.filter(x=>x.id===p.id&&x.line===b.line)){
     for(const k of ['expected','hour','margin','cost','sale','ceiling'])delete x[k]
     x.status='Conflicting quotes'
    }
    continue
   }
   seen.add(key)
   if(!validDate(q.expires)||q.expires<today){row.status='Refresh quote';continue}
   if(!p.revision||b.revision!==p.revision||holds.has(p.id)||!p.due||p.due.slice(0,10)<today||p.due.includes('T')&&p.due<=localTime||p.uncertain){row.status='Review event';continue}
   if(!b.verified||b.verified!==true||b.spec!==q.spec||b.unit!==q.unit||!number(q.moq,1)||!number(b.release,q.moq)||!number(q.factory)||!number(b.other)||!number(b.reference,0.01))continue
   const plan=pricePlan(b.reference)
   if(!plan?.sale)continue
   const cost=b.other+q.factory,profit=plan.sale-cost
   const eligible=cost<=plan.cost+1e-10
   Object.assign(row,{sale:plan.sale,ceiling:floorCent(plan.cost-b.other),cost,margin:profit/plan.sale*100,status:eligible?'Meets target':'Below target'})
   if(eligible&&p.review?.version===p.revision&&p.review.complete===true&&p.review.viable===true&&!p.blocker&&number(b.units,b.release)&&number(b.chance,0,100)&&number(b.expense)&&number(b.hours,.01)){
    row.expected=profit*b.units*b.chance/100-b.expense
    row.hour=row.expected/b.hours
   }
  }
 }
 return rows.sort((a,b)=>(b.hour??-Infinity)-(a.hour??-Infinity))
}

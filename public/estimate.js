import {settings,pricePlan,floorCent} from './targets.js'
const valid=(v,min=0,max=1e10)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
export function estimate(x){
 const result={status:'Verify fit'}
 if(!x.verified)return result
 if(!valid(x.price,0.000001)||!valid(x.other)||!valid(x.target,0,99.99))return {status:'Missing costs'}
 result.ceiling=floorCent(floorCent(x.price*(1-x.target/100))-x.other)
 if(!valid(x.factory))return {status:result.ceiling<0?'Other costs too high':'Awaiting quote',ceiling:result.ceiling}
 const net=x.price-x.other-x.factory
 result.margin=net*100/x.price
 result.status=x.factory<=result.ceiling?'Meets target':'Below target'
 if(valid(x.qty,0.000001)){
  result.gross=net*x.qty
  if(valid(x.chance,0,100)&&valid(x.expense)&&valid(x.hours,0.01)){
   result.expected=result.gross*x.chance/100-x.expense
   result.hour=result.expected/x.hours
  }
 }
 return result
}
if(typeof document!=='undefined'){
 const $=s=>document.querySelector(s), money=v=>v===undefined?'—':v.toLocaleString('en-US',{style:'currency',currency:'USD'})
 const fields={reference:'Reference per unit ($)',other:'Other costs per unit ($)',qty:'Units if won',chance:'Win chance (%)',expense:'Pursuit expense ($)',hours:'Pursuit hours'}
 let next=0
 function add(){
  const row=document.createElement('section')
  const id=++next
  row.className='sheet buyer'
  row.dataset.id=id
  row.innerHTML='<div class="buyerTop"><h3>Buyer '+id+'</h3><label>Buyer name (optional)<input maxlength="60" type="text" autocomplete="off" class="buyerName"></label><label class="verified"><input type="checkbox" autocomplete="off">Same specification and unit verified</label><button class="remove">Remove</button></div><div class="fields">'+Object.entries(fields).map(([key,label])=>'<label>'+label+'<input autocomplete="off" type="number" inputmode="decimal" step="any" min="0" '+(key==='chance'?'max="100"':'')+' data-key="'+key+'"></label>').join('')+'</div><div class="metrics"></div>'
  row.querySelector('button').onclick=()=>{row.remove();update()}
  $('#rows').append(row)
  update()
 }
 function update(){
  let passed=0
  const list=[]
  for(const row of document.querySelectorAll('.buyer')){
   const values={verified:row.querySelector('[type=checkbox]').checked,factory:$('#factory').valueAsNumber,target:$('#target').valueAsNumber}
   for(const el of row.querySelectorAll('[data-key]'))values[el.dataset.key]=el.valueAsNumber
   const plan=pricePlan(values.reference,$('#discount').valueAsNumber,values.target)
   values.price=plan?.sale
   const r=estimate(values)
   if(r.status==='Meets target')passed++
   if(r.hour!==undefined)list.push({id:row.dataset.id,name:row.querySelector('.buyerName').value.trim(),...r})
   row.querySelector('.metrics').innerHTML=[['Target sale',money(plan?.sale)],['Max delivered cost',money(plan?.cost)],['Margin check',r.status],['Max factory price',money(r.ceiling)],['Gross margin',r.margin===undefined?'—':r.margin.toFixed(2)+'%'],['Gross profit if won',money(r.gross)]].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')
  }
  $('#summary').textContent=passed+' of '+document.querySelectorAll('.buyer').length+' buyers meet target'
  const ranking=$('#ranking')
  ranking.replaceChildren()
  if(!list.length)ranking.innerHTML='<li>Complete a buyer scenario to calculate return.</li>'
  for(const r of list.sort((a,b)=>b.hour-a.hour)){
   const li=document.createElement('li'),title=document.createElement('b')
   title.textContent=(r.name||'Buyer '+r.id)+' · '+money(r.hour)+'/hr'
   li.append(title,money(r.expected)+' expected · '+r.status)
   ranking.append(li)
  }
 }
 $('#add').onclick=add
 $('#reset').onclick=()=>{next=0;$('#rows').replaceChildren();$('#factory').value='';$('#target').value=settings.margin;$('#discount').value=settings.discount;add();add()}
 document.addEventListener('input',update)
 $('#reset').click()
 const ref=Number(new URLSearchParams(location.hash.slice(1)).get('ref'))
 if(valid(ref,0.000001)){$('[data-key=reference]').value=ref;update()}
 window.addEventListener('pagehide',()=>$('#reset').click())
}

import {authorize,database} from './operator.mjs'
import {conditions,validId} from '../scan.mjs'
const form=document.querySelector('form'),output=document.querySelector('#results')
const message=document.querySelector('#message'),more=document.querySelector('#more')
const requested=new URLSearchParams(location.search).get('plant')
if(validId(requested||''))form.elements.plant.value=requested
let auth,plant,cursor
function render(d){
  const data=Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,v.stringValue??Number(v.integerValue)]))
  const card=document.createElement('article')
  const heading=document.createElement('h2')
  heading.textContent=data.id+' · '+new Date(data.time).toLocaleString()
  const dx=conditions[data.condition]
  const detail=document.createElement('p')
  detail.textContent=dx?dx[0]+' · '+data.confidence+'% model confidence. '+dx[1]:'Uncertain symptoms. Check a single leaf in even light.'
  const dl=document.createElement('dl')
  for(const [key,label,unit=''] of [['stage','Stage'],['health','Health','%'],['greenPct','Green pigment','%'],['leaves','Leaves'],['tomatoes','Tomatoes'],['flowers','Flowers'],['buds','Buds'],['fruits','Fruits'],['regions','Regions'],['confidence','Model score','%']]){
    const tile=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd')
    dt.textContent=label;dd.textContent=data[key]==null?'—':data[key]+unit
    tile.append(dt,dd);dl.append(tile)
  }
  card.append(heading,detail,dl);output.append(card)
}
async function page(){
  const prefix=database.split('/v1/')[1]+'/scans/'+plant+'-'
  const bound=(referenceValue,before)=>({values:[{referenceValue}],before})
  // Existing document names end in a fixed-width millisecond timestamp.
  const structuredQuery={from:[{collectionId:'scans'}],limit:30,
    orderBy:[{field:{fieldPath:'__name__'},direction:'DESCENDING'}],
    startAt:bound(cursor||prefix+'9999999999999',!cursor),endAt:bound(prefix+'0000000000000',false)}
  const r=await fetch(database+':runQuery',{method:'POST',cache:'no-store',
    headers:{Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({structuredQuery})})
  if(!r.ok)throw Error('Unable to read history. Enter the password again.')
  const docs=(await r.json()).map(row=>row.document).filter(Boolean)
  docs.forEach(render)
  cursor=docs.at(-1)?.name
  more.hidden=docs.length<30
  message.textContent=output.childElementCount+' readings shown for '+plant
}
async function load(first){
  more.disabled=form.querySelector('button').disabled=true
  message.textContent='Loading readings…'
  try{
    if(first){
      output.replaceChildren();more.hidden=true;cursor=null
      plant=form.elements.plant.value.toUpperCase()
      const password=form.elements.access.value
      form.elements.access.value=''
      auth=await authorize(password)
    }
    await page()
  }catch(e){message.textContent=e.message}
  finally{more.disabled=form.querySelector('button').disabled=false}
}
form.onsubmit=e=>{e.preventDefault();load(true)}
more.onclick=()=>load(false)
window.addEventListener('pagehide',()=>{auth=null;output.replaceChildren();more.hidden=true;message.textContent=''})

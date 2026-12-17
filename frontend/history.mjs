import {authorize,database} from './operator.mjs'
import {conditions,validId} from '../scan.mjs'
import {directory,allDocs,keyOf,decode,label,resolveId} from '../profiles.mjs'
const $=id=>document.getElementById(id)
const lookup=$('lookup'),edit=$('edit'),results=$('results'),more=$('more')
const params=new URLSearchParams(location.search)
let names=new Map(),sources=new Set(),auth,source,cursor,photos=new Map(),generation=0
function current(){return names.get(source)?.code||source}
function parts(code){return code.match(/[0-9]+/g)}
async function catalog(){
  const [profiles,latest,positions]=await Promise.all([directory(),allDocs('latest'),allDocs('positions')])
  names=profiles
  sources=new Set([...names.keys(),...latest.map(keyOf),...positions.map(keyOf)])
  $('catalog').replaceChildren()
  for(const key of [...sources].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))){
    const item=document.createElement('option')
    item.value=names.get(key)?.code||key
    item.label=label(names,key)
    $('catalog').append(item)
  }
}
function describe(){
  $('title').textContent=label(names,source)
  lookup.elements.plant.value=current()
  edit.elements.nickname.value=names.get(source)?.name||''
  const [b,v,p]=parts(current())
  edit.elements.bed.value=b;edit.elements.vertical.value=v;edit.elements.number.value=p
  $('profile').hidden=false
  for(const el of results.querySelectorAll('[data-identity]'))el.textContent=identity()
}
function identity(key=source){
  const [b,v,p]=parts(names.get(key)?.code||key)
  return label(names,key)+' · Bed '+b+' · Vertical '+v+' · Plant '+p
}
function filters(){
  const bar=$('filters')
  bar.hidden=false
  bar.style.cssText='display:flex;flex-wrap:wrap;gap:8px;max-height:180px;overflow:auto'
  bar.replaceChildren()
  const sorted=[...sources].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
  for(const key of ['',...sorted]){
    const button=document.createElement('button')
    button.textContent=key?label(names,key):'All plants ('+sources.size+')'
    button.setAttribute('aria-pressed',String(key===source))
    if(key!==source)button.style.cssText='background:#dfede5;color:#18533e'
    button.onclick=()=>{
      if(more.disabled||lookup.querySelector('button').disabled)return
      lookup.elements.plant.value=key?(names.get(key)?.code||key):''
      load(true)
    }
    bar.append(button)
  }
}
async function previews(){
  const token=++generation
  const frames=new Map()
  const stations=await allDocs('stations').catch(()=>[])
  await Promise.allSettled(stations.map(async station=>{
    const r=await fetch(database+'/previews/'+keyOf(station),{cache:'no-store',signal:AbortSignal.timeout(9000)})
    if(!r.ok)return
    const f=decode(await r.json())
    for(const key of f.targets?.split(',')||[])frames.set(key+'-'+f.captured,f.jpeg)
  }))
  if(generation!==token)return
  photos=frames
  for(const card of results.children)picture(card)
}
function picture(card){
  const jpeg=photos.get(card.dataset.key)
  const area=card.querySelector('figure')
  area.replaceChildren()
  if(!jpeg){area.textContent='Data only · No matching current preview';return}
  const image=document.createElement('img')
  image.alt='Current camera frame for this reading'
  image.src='data:image/jpeg;base64,'+jpeg
  image.style.cssText='width:100%;max-height:340px;object-fit:contain;background:#102f27;border-radius:14px'
  area.append(image)
}
function render(doc){
  const data=decode(doc)
  const card=document.createElement('article')
  card.dataset.key=data.id+'-'+data.time
  card.innerHTML='<h2 data-identity></h2><time></time><figure style="margin:14px 0;color:#567264;font-size:13px"></figure><h3></h3><p></p><dl></dl>'
  card.querySelector('h2').textContent=identity(data.id)
  const time=new Date(data.time)
  card.querySelector('time').textContent=time.toLocaleDateString(undefined,{dateStyle:'long'})+' · '+time.toLocaleTimeString()
  const dx=conditions[data.condition]
  card.querySelector('h3').textContent=dx?'Screening · '+dx[0]:'Screening inconclusive'
  card.querySelector('p').textContent=dx?dx[1]+' Confirm suspected disease before treatment.':'Retake a close-up in even light. Include the underside of affected leaves.'
  for(const [key,title,unit=''] of [['stage','Growth stage'],['health','Health score','%'],['greenPct','Green pigment','%'],['leaves','Leaves'],['tomatoes','Red tomatoes'],['flowers','Flowers'],['buds','Buds'],['fruits','Total fruit'],['regions','Regions'],['confidence','Model score','%']]){
    const tile=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd')
    dt.textContent=title;dd.textContent=data[key]==null?'—':data[key]+unit
    if(key==='leaves'){
      dd.dataset.leaves=''
      if(doc.fields.verifiedLeaves?.booleanValue)dt.textContent='Leaves · verified'
    }
    tile.append(dt,dd);card.querySelector('dl').append(tile)
  }
  leafEditor(card,doc,data)
  picture(card);results.append(card)
}
async function page(){
  const prefix=database.split('/v1/')[1]+'/scans/'+source+'-'
  const bound=(referenceValue,before)=>({values:[{referenceValue}],before})
  const structuredQuery={from:[{collectionId:'scans'}],limit:30,
    orderBy:[{field:{fieldPath:'__name__'},direction:'DESCENDING'}],
    startAt:bound(cursor||prefix+'9999999999999',!cursor),endAt:bound(prefix+'0000000000000',false)}
  if(!source){
    structuredQuery.orderBy.unshift({field:{fieldPath:'time'},direction:'DESCENDING'})
    delete structuredQuery.endAt
    delete structuredQuery.startAt
    if(cursor)structuredQuery.startAt={values:[cursor.fields.time,{referenceValue:cursor.name}],before:false}
  }
  const r=await fetch(database+':runQuery',{method:'POST',cache:'no-store',
    headers:{Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({structuredQuery})})
  if(!r.ok){auth=null;lookup.elements.access.required=true;throw Error('Unable to read history. Enter the password again.')}
  const docs=(await r.json()).map(row=>row.document).filter(Boolean)
  docs.forEach(render)
  cursor=source?docs.at(-1)?.name:docs.at(-1)
  more.hidden=docs.length<30
  $('message').textContent=(source?label(names,source):'All plants')+' · '+results.childElementCount+' readings shown · Newest first'
}
async function load(first){
  more.disabled=lookup.querySelector('button').disabled=true
  $('message').textContent='Loading readings…'
  try{
    if(first){
      results.replaceChildren();more.hidden=true;cursor=null;photos.clear();$('profile').hidden=true
      const value=lookup.elements.plant.value.trim()
      const password=lookup.elements.access.value
      lookup.elements.access.value=''
      if(!auth||password)auth=await authorize(password)
      lookup.elements.access.required=false
      lookup.elements.access.placeholder='Signed in'
      await catalog()
      const matches=[...names].filter(([,p])=>p.name&&p.name.toLowerCase()===value.toLowerCase())
      if(value&&!validId(value.toUpperCase())&&matches.length!==1)throw Error('Select a unique plant name or ID.')
      source=!value?'':validId(value.toUpperCase())?resolveId(names,value.toUpperCase()):matches[0][0]
      if(source&&!sources.has(source))throw Error('No position or reading found for that ID.')
      if(source)describe()
      filters()
      history.replaceState(null,'',source?'?plant='+source:location.pathname)
      $('feedback').textContent='Changes apply to this plant and all its readings.'
      previews()
    }
    await page()
  }catch(e){$('message').textContent=e.message}
  finally{more.disabled=lookup.querySelector('button').disabled=false}
}
edit.onsubmit=async e=>{
  e.preventDefault()
  const fields=edit.elements
  const code='B'+Number(fields.bed.value)+'V'+Number(fields.vertical.value)+'P'+Number(fields.number.value)
  const name=fields.nickname.value.trim(),password=fields.access.value
  fields.access.value=''
  const button=edit.querySelector('button')
  button.disabled=lookup.querySelector('button').disabled=true
  try{
    const Authorization=await authorize(password)
    const before=names.get(source)?.updated
    await catalog()
    if(names.get(source)?.updated!==before)throw Error('This plant changed on another device. Reload its readings first.')
    if(code!==source&&(sources.has(code)||resolveId(names,code)!==code&&resolveId(names,code)!==source))throw Error('That plant number is already allocated.')
    const guard=before?'updateTime='+encodeURIComponent(before):'exists=false'
    const r=await fetch(database+'/profiles/'+source+'?currentDocument.'+guard,{method:'PATCH',
      headers:{Authorization,'Content-Type':'application/json'},
      body:JSON.stringify({fields:{code:{stringValue:code},name:{stringValue:name}}})})
    if(!r.ok)throw Error('Could not save. Refresh the plant and try again.')
    names.set(source,{name,code,updated:(await r.json()).updateTime})
    describe()
    filters()
    $('feedback').textContent='Saved · '+label(names,source)
    history.replaceState(null,'','?plant='+source)
  }catch(err){$('feedback').textContent=err.message}
  finally{button.disabled=lookup.querySelector('button').disabled=false}
}
lookup.onsubmit=e=>{e.preventDefault();load(true)}
more.onclick=()=>load(false)
const requested=params.get('plant')
lookup.elements.plant.value=validId(requested||'')?requested:''
catalog().then(()=>{
  if(validId(requested||'')&&lookup.elements.plant.value===requested)lookup.elements.plant.value=names.get(requested)?.code||requested
}).catch(()=>{$('message').textContent='Plant list unavailable. Try again when connected.'})
setInterval(()=>{if(auth&&!document.hidden)previews()},60000)
window.addEventListener('pagehide',()=>{$('filters').replaceChildren();lookup.elements.access.required=true;lookup.elements.access.placeholder=''})
window.addEventListener('pagehide',()=>{generation++;auth=null;photos.clear();results.replaceChildren();$('profile').hidden=true;more.hidden=true;$('message').textContent=''})
function leafEditor(card,doc,data){
  const adjust=document.createElement('details')
  adjust.style.marginTop='16px'
  adjust.innerHTML='<summary style="cursor:pointer;color:#087254">Correct leaf count</summary><form method="post" class="controls"><label>Verified leaves<input type="number" required min="0" max="10000" name="leaves"></label><label>Operator password<input type="password" required name="access" autocomplete="off"></label><button>Save count</button><small role="status"></small></form>'
  const form=adjust.querySelector('form')
  form.elements.leaves.value=data.leaves??''
  form.onsubmit=async e=>{
    e.preventDefault()
    const button=form.querySelector('button'),status=form.querySelector('small')
    const count=String(Number(form.elements.leaves.value)),password=form.elements.access.value
    form.elements.access.value=''
    button.disabled=true
    try{
      const Authorization=await authorize(password)
      const latest=await fetch(database+'/latest/'+data.id,{cache:'no-store'})
      if(!latest.ok&&latest.status!==404)throw Error('Unable to check the current reading.')
      const current=latest.ok?await latest.json():null
      const fields={leaves:{integerValue:count},verifiedLeaves:{booleanValue:true}}
      const write=(d,f)=>({update:{name:d.name,fields:f},updateMask:{fieldPaths:Object.keys(f)},currentDocument:{updateTime:d.updateTime}})
      const writes=[write(doc,fields)]
      if(current&&decode(current).time===data.time)writes.push(write(current,{leaves:fields.leaves}))
      const response=await fetch(database+':commit',{method:'POST',headers:{Authorization,'Content-Type':'application/json'},body:JSON.stringify({writes})})
      if(!response.ok)throw Error('Reading changed or save failed. Reload before retrying.')
      doc.updateTime=(await response.json()).writeResults[0].updateTime
      const leaves=card.querySelector('[data-leaves]')
      leaves.textContent=count;leaves.previousElementSibling.textContent='Leaves · verified'
      status.textContent='Verified count saved.'
    }catch(err){status.textContent=err.message}
    finally{button.disabled=false}
  }
  card.append(adjust)
}

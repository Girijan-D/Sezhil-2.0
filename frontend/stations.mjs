import {directory,label,resolveId} from '../profiles.mjs'
let names=new Map()
import {command} from './operator.mjs'
const base='https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents/'
const panel=document.createElement('section')
panel.className='card'
panel.id='cameras'
panel.innerHTML=`<div class="card-header-split"><h3 class="card-title">Pi cameras</h3><button class="btn-refresh">Refresh cameras</button></div>
<p class="card-subtitle" role="status">Checking stations…</p><div class="stations"></div>`
document.querySelector('#plant-readings').before(panel)
const list=panel.querySelector('.stations'),note=panel.querySelector('p')
const cache=new Map()
const controls=new Map()
function cameraForm(id,online){
  if(controls.has(id)){
    const existing=controls.get(id)
    existing.querySelector('button').disabled=!online||existing.dataset.active==='yes'
    return existing
  }
  const form=document.createElement('form')
  form.method='post'
  form.className='controls'
  form.innerHTML=`<label>Plant ID<input name="plant" value="B1V1P1" required maxlength="18" pattern="[Bb][0-9]{1,5}[Vv][0-9]{1,5}[Pp][0-9]{1,5}" autocapitalize="characters"></label>
    <label>Operator password<input name="access" type="password" required autocomplete="off"></label>
    <button>Scan now</button><small role="status">One extra capture. The 5-minute schedule stays active.</small>`
  const button=form.querySelector('button'),msg=form.querySelector('small')
  button.disabled=!online
  form.onsubmit=async e=>{
    e.preventDefault()
    if(button.disabled)return
    form.dataset.active='yes';button.disabled=true
    const plant=form.elements.plant.value.toUpperCase(),password=form.elements.access.value
    form.elements.access.value=''
    msg.textContent='Requesting '+plant+'…'
    try{
      const nonce=await command(id,resolveId(names,plant),password)
      msg.textContent='Queued · waiting for the Pi'
      const until=Date.now()+120000
      while(Date.now()<until){
        await new Promise(resolve=>setTimeout(resolve,4000))
        const state=await read('stations/'+id).catch(()=>null)
        if(state?.fields.ack?.stringValue!==nonce)continue
        const result=state.fields.result?.stringValue
        if(result==='capturing'){msg.textContent='Capturing and screening…';continue}
        msg.textContent=plant+' · '+({saved:'Reading saved',pending:'Saved on Pi. Upload pending.',rejected:'Frame captured. No confirmed tomato reading.',error:'Capture failed. Check the camera.'}[result]||'Check the latest reading.')
        if(result==='saved')document.querySelector('#plant-refresh').click()
        await update()
        return
      }
      msg.textContent='No confirmation. Check that the Pi is online and updated.'
    }catch(e){msg.textContent=e.message}
    finally{form.dataset.active='no';button.disabled=false}
  }
  controls.set(id,form)
  return form
}
let loading=false
async function read(path){
  const r=await fetch(base+path,{cache:'no-store',signal:AbortSignal.timeout(12000)})
  if(!r.ok)throw Error()
  return r.json()
}
function render(doc){
  const id=doc.name.split('/').pop()
  const d=Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,Number(v.integerValue)]))
  const last=Date.parse(doc.updateTime)
  const online=Date.now()-last<150000
  const card=document.createElement('article')
  card.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:20px;margin-top:16px;align-items:center'
  card.innerHTML=`<figure style="margin:0"><img hidden style="width:100%;border-radius:16px" alt="Latest Raspberry Pi camera frame"><figcaption class="card-subtitle"></figcaption></figure><section><strong></strong><p class="card-subtitle"></p><dl style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px"></dl></section>`
  const title=card.querySelector('strong')
  title.textContent='Pi '+id.slice(-6)+' · '+(online?'Online':'Offline or delayed')
  title.style.color=online?'#087152':'#985817'
  card.querySelector('section').append(cameraForm(id,online))
  card.querySelector('p').textContent='Last contact '+new Date(last).toLocaleString()
  for(const [name,n,unit] of [['CPU temperature',d.temp/10,' °C'],['CPU speed',d.mhz,' MHz'],['CPU usage',d.cpu,'%'],['RAM usage',d.ram,'%'],['Network traffic',d.kbps,' kb/s'],['Analysis time',d.lastScan/1000,' s']]){
    const tile=document.createElement('div')
    tile.style.cssText='background:#05966918;padding:10px;border-radius:12px'
    const dt=document.createElement('dt'),dd=document.createElement('dd')
    dt.className='card-subtitle';dt.textContent=name
    dd.textContent=n>=0?n+unit:'—'
    tile.append(dt,dd);card.querySelector('dl').append(tile)
  }
  const caption=card.querySelector('figcaption'),img=card.querySelector('img')
  caption.textContent='Waiting for camera'
  list.append(card)
  if(!d.frameTime){cache.delete(id);return}
  const show=f=>{
    img.src='data:image/jpeg;base64,'+f.jpeg.stringValue
    img.hidden=false
    const t=Number(f.captured.integerValue)
    const result=t!==d.frameTime||d.accepted<0?'Processing':d.accepted?d.accepted+' tomato regions screened':'No confirmed tomato reading'
    caption.textContent=new Date(t).toLocaleString()+' · '+result
    const targets=f.targets?.stringValue?.split(',')||[]
    if(targets.length){
      const url='./plants.html?plant='+encodeURIComponent(targets[0])+'&frame='+t
      const link=document.createElement('a')
      link.href=url
      link.title='Open plant details'
      img.replaceWith(link);link.append(img)
      const links=document.createElement('nav')
      links.className='plant-links'
      links.style.cssText='padding:10px;justify-content:center'
      for(const key of targets){
        const item=document.createElement('a')
        item.href='./plants.html?plant='+encodeURIComponent(key)+'&frame='+t
        item.textContent=label(names,key)
        links.append(item)
      }
      caption.after(links)
      const field=card.querySelector('input[name=plant]')
      if(!field.dataset.custom){
        field.value=names.get(targets[0])?.code||targets[0]
        field.oninput=()=>field.dataset.custom='true'
      }
    }
  }
  const old=cache.get(id)
  if(old && Number(old.captured.integerValue)===d.frameTime)show(old)
  else read('previews/'+id).then(({fields})=>{
    if(!card.isConnected)return
    cache.set(id,fields);show(fields)
  }).catch(()=>caption.textContent='Preview unavailable')
}
async function update(){
  if(loading||document.hidden)return
  if(document.activeElement?.matches('#cameras input'))return
  loading=true
  try{
    const {documents=[]}=await read('stations?pageSize=100')
    names=await directory().catch(()=>names)
    list.replaceChildren()
    for(const doc of documents)render(doc)
    note.textContent=documents.length?'Latest public frame per Pi · Status updates every minute':'Waiting for a Pi station to connect'
  }catch{
    list.replaceChildren()
    note.textContent='Cannot reach Firebase. Station status unknown.'
  }finally{loading=false}
}
panel.querySelector('button').onclick=update
document.addEventListener('visibilitychange',update)
setInterval(update,60000)
update()

import {diseaseLabel,scanMeter,leafCounter,conditions,validId,interval,analyze,greenLayer,scanAdvice} from './scan.mjs?rev=d7c310b'
import {payload,send,restoreRecords,retained,retryQueue} from './sync.mjs?rev=73e2e77'

// Keep public scanner links inside the dashboard. The local station and
// portable file still own their camera sessions.
if(window.parent===window && location.protocol==='https:' && location.pathname.endsWith('/image.html')){
  location.replace(new URL('frontend/index.html#scan',location.href))
}
const $=id=>document.getElementById(id), text=(id,value)=>$(id).textContent=value
const video=document.querySelector('video'),canvas=document.querySelector('canvas')
const notify=s=>text('message',s)
const headless=location.origin==='http://127.0.0.1:8765'&&new URLSearchParams(location.search).has('station')
const whole=[0,0,1,1]
const manualMask=document.createElement('canvas')
let expiry
let plants=[],photo,box=whole,stream,busy=false,latest,next=0,start,records=[]
try{
  records=restoreRecords(localStorage.getItem('sezhil-v2'))
}catch{}
const shapes={
  leaves:'M3 19Q0 2 22 2Q21 24 5 20L17 7Z',
  tomatoes:'M8 6Q0 5 2 15T12 23Q22 23 22 13Q22 5 15 6L19 3L13 4L12 0L10 4L5 3Z',
  flowers:'M12 7C5-5 0 6 6 10C-6 12 4 21 9 16C7 28 20 23 16 16C27 20 25 6 17 10C25 0 12-3 12 7',
  buds:'M12 20Q0 14 12 1Q24 14 12 20M11 19H13V24H11Z',
  fruits:'M12 7C-5 2 2 24 12 23C23 24 27 3 12 7M12 6Q12 0 19 1Q18 7 12 6'
}
for(const [k,path] of Object.entries(shapes)){
  const row=document.createElement('div')
  row.innerHTML='<span><svg viewBox="0 0 24 24"><path d="'+path+'"/></svg>'+k[0].toUpperCase()+k.slice(1)+'</span><b id="'+k+'">—</b>'
  $('parts').append(row)
}
function show(r){
  text('plant',r?.id||'Awaiting scan')
  for(const k of [...Object.keys(shapes),'stage','health'])text(k,r?.[k]??'—')
  if($('health-bar')){
    $('health-bar').hidden=!Number.isFinite(r?.health)
    $('health-bar').value=r?.health??0
  }
  if($('soil-est'))$('soil-est').textContent=Number.isFinite(r?.moisture)?'≈ '+r.moisture+'%':'—'
  text('greenPct',r?.greenPct!=null?r.greenPct+'%':'—')
  const dx=conditions[r?.condition]
  const name=diseaseLabel(r)
  text('health',Number.isFinite(r?.health)?r.health+'%':'—')
  text('condition',r?name.replace(/^(Possible tomato|Likely tomato|Leaf screening) · /,'Tomato plant · '):'Disease screening pending')
  text('advice',!r?'Scan a leaf to check for signs of disease or pests.':scanAdvice(r)+(dx?' Confirm with an agronomist before treatment.':''))
  if(r&&!Number.isFinite(r.health))text('health','Unavailable')
}
function history(){
  if(!records.length)return
  const waiting=records.filter(row=>row.state!=='Synced').length
  text('syncState',waiting?waiting+' pending · auto-retry':'Firebase · synced')
  // The unattended station never displays the local log.
  if(headless)return
  $('download').disabled=false
  $('records').replaceChildren()
  for(const scan of records){
    const row=document.createElement('div')
    row.className='row'
    for(const value of [scan.id,new Date(scan.time).toLocaleString(),diseaseLabel(scan),scan.state]){
      const item=document.createElement('span')
      item.textContent=value;row.append(item)
    }
    const open=document.createElement('button')
    open.textContent='View'
    open.onclick=()=>{if(!busy){clear();show(scan);text('source','Historical record');notify('No photo stored for this scan.');location.hash='scanner'}}
    row.append(open)
    if(scan.state==='Sync failed'){
      const retry=document.createElement('button')
      retry.textContent='Retry'
      retry.onclick=()=>sync(scan)
      row.append(retry)
    }
    $('records').append(row)
  }
}
function persist(){
  records=retained(records)
  try{localStorage.setItem('sezhil-v2',JSON.stringify(records))}catch{notify('Browser storage is full or blocked. Export CSV before closing.')}
  history()
}
async function sync(r){
  if(r.state==='Syncing'||r.state==='Synced')return
  r.state='Syncing';persist()
  try{await send(r);r.state='Synced'}catch{r.state='Sync failed'}
  persist()
}
function save(id,result,time=Date.now()){
  if(!validId(id))throw Error('Use an ID like B1V1P1.')
  const r={...payload({...result,id,time}),state:'Local'}
  show(r)
  records.unshift(r)
  notify('Saved '+id+' on this device.')
  return sync(r).then(()=>r.state==='Synced')
}
function stop(){
  stream?.getTracks().forEach(track=>track.stop())
  stream=null;video.srcObject=null;video.hidden=true
}
const meter=scanMeter($('message'))
const saveReading=$('saveReading')
let estimate
let batch=[]
const multi=document.createElement('button'),list=document.createElement('div')
multi.textContent='Scan multiple plants';multi.type='button';multi.hidden=true
saveReading.after(multi,list)
function resetBatch(){
  batch=[];list.replaceChildren();saveReading.textContent='Save reading'
}
function batchIds(id){
  const match=/^(B\d{1,5}V\d{1,5}P)(\d{1,5})$/.exec(id)
  if(!match||Number(match[2])<1||Number(match[2])+batch.at(-1).slot>99999)return []
  return batch.map(row=>match[1]+(Number(match[2])+row.slot))
}
function showBatch(){
  const ids=batchIds($('plantId').value.toUpperCase())
  list.replaceChildren()
  batch.forEach(({reading,slot},i)=>{
    const item=document.createElement('p')
    item.textContent='Position '+(slot+1)+' · '+(ids[i]||'Check ID')+' · '+reading.stage+' · '+reading.leaves+' leaves · '+diseaseLabel(reading)
    list.append(item)
  })
  return ids
}
const rangeNote=document.createElement('p')
$('plantId').after(rangeNote)
$('plantId').addEventListener('input',()=>{
  if(!batch.length)return
  const ids=showBatch()
  rangeNote.textContent=ids.length?'Save positions as '+ids.join(', '):'Check starting ID'
})
multi.onclick=()=>attempt(async()=>{
  if(!photo||plants.length)return
  const n=Number(prompt('Number of plants side by side, left to right. Use one plant per equal column.', '2'))
  if(!n)return
  if(!Number.isInteger(n)||n<2||photo.width/n<32){notify('Choose at least two positions with 32 pixels per plant.');return}
  resetBatch();resetMarks(false);latest=null;saveReading.hidden=true;box=whole;draw()
  const frame=photo,items=[],ctx=canvas.getContext('2d')
  for(let slot=0;slot<n;slot++){
    const roi=[slot/n,0,1/n,1]
    try{
      const reading=await analyze(frame,roi,(step,p)=>meter((100*slot+p)/n,'Plant '+(slot+1)+' · '+step))
      if(reading.reason!=='Tomato not confirmed'&&reading.reason!=='Analysis unavailable')items.push({slot,reading})
    }catch(err){if(!err.reason)throw err}
    if(frame!==photo)return
    ctx.strokeStyle='#d2ff80';ctx.lineWidth=3;ctx.strokeRect(slot*canvas.width/n,0,canvas.width/n,canvas.height)
  }
  batch=items;meter(100,'Scan complete')
  if(!batch.length){show(null);notify('No clear plants. Select a smaller area.');return}
  latest=batch[0].reading;show(latest);text('plant','Position '+(batch[0].slot+1))
  $('plantId').value='B1V1P1';showBatch();saveReading.textContent='Save '+batch.length+' readings';saveReading.hidden=false
  notify(batch.length+' of '+n+' positions ready. Empty or rejected positions keep their place.')
})
function clear(){
  resetBatch();multi.hidden=true
  meter(null);saveReading.hidden=true;latest=null
  resetMarks(false)
  if($('identity').open){latest=null;$('identity').close()}
  manualMask.width=manualMask.height=0;manualMask.hidden=true
  clearTimeout(expiry);canvas.width=canvas.height=0
  stop();photo?.close?.();photo=null;box=whole;start=null
  canvas.hidden=$('rescan').hidden=$('reset').hidden=true
  $('vine').hidden=false
  text('source','No image selected');text('scanText',plants.length?'Scan now':'Scan with camera')
  show(null);notify(plants.length?'Pi camera · Latest frame is public.':'Frame one plant or leaf in good light. Photos stay on this device.')
}
function draw(){
  const scale=Math.min(1,1100/Math.max(photo.width,photo.height))
  canvas.width=photo.width*scale;canvas.height=photo.height*scale
  const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height
  c.drawImage(photo,0,0,w,h)
  if(manualMask){
    const pixels=c.getImageData(0,0,w,h)
    greenLayer(pixels.data)
    manualMask.width=w;manualMask.height=h
    manualMask.getContext('2d').putImageData(pixels,0,0)
    pixels.data.fill(0)
    manualMask.hidden=false
  }
  const [x,y,a,b]=box
  if(a<1||b<1){
    c.strokeStyle='#d2ff80';c.lineWidth=4;c.strokeRect(x*w,y*h,a*w,b*h)
  }
  $('vine').hidden=true;canvas.hidden=false
}
function point(e){
  const r=canvas.getBoundingClientRect()
  return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(n=>Math.min(1,Math.max(0,n)))
}
canvas.onpointerdown=e=>{
  if(!busy&&photo&&!plants.length){
    resetBatch();canvas.setPointerCapture(e.pointerId);start=point(e);latest=null;saveReading.hidden=true;resetMarks(false)
  }
}
canvas.onpointermove=e=>{
  if(!start)return
  const [x,y]=point(e),[a,b]=start
  box=[Math.min(x,a),Math.min(y,b),Math.abs(x-a),Math.abs(y-b)]
  draw()
}
canvas.onpointerup=canvas.onpointercancel=()=>{
  if(!start)return
  start=null
  if(Math.min(box[2],box[3])<.03)box=whole
  latest=null;saveReading.hidden=true;meter(null);resetMarks(false)
  show(null);draw();notify('Press Scan selected area to check this plant.')
}
function lock(value){
  busy=value;multi.disabled=value
  for(const k of ['openFiles','dismissFiles','commitFiles'])if($(k))$(k).disabled=value
  for(const k of ['scan','choose','reset','rescan','saveReading'])$(k).disabled=value
}
let station
async function run(auto=false,requested,marks=[]){
  show(null)
  if(plants.length){
    const started=performance.now()
    const targets=requested?[plants.find(p=>p.id===requested)||{id:requested,box:whole}]:plants
    const captured=Date.now(),uploads=[]
    station.preview(photo,captured).catch(e=>console.warn(e.message))
    let detected=0
    try{
      for(const plant of targets){
        let reading
        try{
          reading=await analyze(photo,plant.box,notify)
          detected++
        }catch(e){
          reading={condition:-1,stage:'Unknown',confidence:0,regions:0,
            reason:e.reason||'Analysis unavailable'}
        }
        reading.source='Pi'
        reading.station=station.stationId()
        if(!requested)reading.assignment='default'
        uploads.push(save(plant.id,reading,captured))
      }
    }finally{
      photo?.close();photo=null;canvas.width=canvas.height=0
      text('source','Frame released')
      station.finish(detected,performance.now()-started)
    }
    notify(detected+' of '+targets.length+' regions detected.'+(detected<targets.length?' Other regions need review.':''))
    if(requested)return await uploads[0]?'saved':'pending'
  }else{
    resetBatch();multi.hidden=false;latest=null;saveReading.hidden=true;resetMarks(false);draw();$('rescan').hidden=$('reset').hidden=false
    const acquired=$('source').textContent==='Camera photo'?'Photo taken':'Photo loaded'
    meter(15,acquired)
    await new Promise(resolve=>setTimeout(resolve,30))
    latest=await analyze(photo,box,(step,value)=>meter(value,acquired+' · '+step))
    estimate=latest.leaves
    resetMarks(true,marks)
    meter(100,acquired+' · Scan complete')
    show(latest);text('plant','Unsaved')
    notify('Choose Save reading to add this scan to Plants.')
    saveReading.hidden=false; $('plantId').value='B1V1P1'
  }
}
async function attempt(task){
  if(busy)return
  lock(true)
  try{return await task()}
  catch(e){
    meter(null)
    if(photo&&!plants.length){resetMarks(true);text('condition',e.reason||'Analysis unavailable');text('advice','Choose a clearer photo or crop a single leaf.')}
    const msg=e.name==='NotAllowedError'?'Camera permission denied. Choose a photo instead.':e.message
    notify(msg+(photo&&!plants.length?' Drag over a plant to retry.':''))
  }finally{lock(false)}
}
function capture(auto=false,requested){
  return attempt(async()=>{
    if(plants.length){
      clear();notify('Focusing camera…')
      const r=await fetch('./capture',{signal:AbortSignal.timeout(35000),cache:'no-store',method:'POST',headers:{'X-Sezhil':'capture'}})
      if(!r.ok)throw Error('Camera unavailable. Check rpicam-still.')
      const bytes=new Uint8Array(await r.arrayBuffer())
      try{photo=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}))}
      finally{bytes.fill(0)}
      text('source','Camera Module 3')
    }else if(!stream){
      clear()
      if(!navigator.mediaDevices)throw Error('Use HTTPS or choose a photo.')
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2160}}})
      video.srcObject=stream;video.hidden=false;$('vine').hidden=true;$('reset').hidden=false
      try{await video.play()}catch(e){clear();throw e}
      text('source','Live camera');text('scanText','Capture & scan')
      notify('Hold steady and press Capture & scan.')
      return
    }else{
      try{photo=await createImageBitmap(video)}finally{stop()}
      text('source','Camera photo');text('scanText','Scan with camera')
    }
    expiry=setTimeout(clear,interval)
    return run(auto,requested)
  })
}
$('scan').onclick=()=>capture()
$('rescan').onclick=()=>attempt(()=>run())
$('reset').onclick=clear
$('choose').onclick=()=>$('file').click()
function scanFile(file,marks=[]){return attempt(async()=>{
  if(!file||plants.length)return
  clear();$('file').value=''
  meter(5,'Opening photo')
  photo=await createImageBitmap(file)
  expiry=setTimeout(clear,interval)
  text('source',photo.width+' × '+photo.height)
  await run(false,undefined,marks)
  if(latest&&filenameId(file.name))$('plantId').value=filenameId(file.name)
})}
// Filename batches use the same full-frame analyzer and normal sync queue.
function filenameId(name){
  const parts=/^B(\d{1,5})V(\d{1,5})P(\d{1,5})(?:[ _(-].*)?\.[a-z0-9]+$/i.exec(name)
  if(!parts||parts.slice(1).some(n=>Number(n)<1))return ''
  return 'B'+Number(parts[1])+'V'+Number(parts[2])+'P'+Number(parts[3])
}
if($('many')){
  const input=$('many'),panel=$('importPanel'),rows=$('importRows'),commit=$('commitFiles')
  let pending=[],cancel=false
  $('openFiles').onclick=()=>{if(!busy&&!plants.length)input.click()}
  $('stopFiles').onclick=()=>{cancel=true}
  $('dismissFiles').onclick=()=>{if(!busy){pending=[];rows.replaceChildren();panel.hidden=true;clear()}}
  input.onchange=()=>attempt(async()=>{
    const files=Array.from(input.files);input.value=''
    if(!files.length||plants.length)return
    if(pending.length&&!confirm('Discard the unsaved batch and scan new files?'))return
    clear();panel.hidden=false;rows.replaceChildren();pending=[];cancel=false
    commit.hidden=true;$('stopFiles').hidden=false
    const used=new Set(),start=performance.now()
    for(const [i,file] of files.entries()){
      if(cancel)break
      const id=filenameId(file.name),line=document.createElement('p')
      rows.append(line);line.style.overflowWrap='anywhere'
      const prefix=file.name+' → '
      let frame
      try{
        if(!id)throw Error('Skipped · use B1V1P1.jpg')
        if(used.has(id))throw Error('Skipped · duplicate '+id)
        line.textContent=prefix+id+' · Scanning'
        frame=await createImageBitmap(file)
        const reading=await analyze(frame,whole,(step,p)=>meter((i+p/100)*100/files.length,(i+1)+' / '+files.length+' · '+step))
        const check=document.createElement('input');check.type='checkbox';check.checked=true
        const label=document.createElement('label');label.append(check,' '+prefix+id+' · '+reading.stage+' · '+reading.leaves+' leaves · '+reading.tomatoes+' tomatoes · '+diseaseLabel(reading))
        line.replaceChildren(label);used.add(id);pending.push({id,reading,check,line});show({...reading,id})
      }catch(e){line.textContent=prefix+(e.reason||e.message)}
      finally{frame?.close()}
      const seconds=Math.ceil((performance.now()-start)*(files.length-i-1)/(i+1)/1000)
      meter((i+1)*100/files.length,(i+1)+' / '+files.length+' done · ~'+seconds+' s left')
    }
    $('stopFiles').hidden=true;commit.hidden=!pending.length
    notify((cancel?'Stopped. ':'')+pending.length+' of '+files.length+' ready. Review the checked readings before saving.')
  })
  commit.onclick=()=>attempt(async()=>{
    const selected=pending.filter(r=>r.check.checked)
    if(!selected.length)return notify('Select at least one reading.')
    let ids=selected.map(r=>r.id)
    if(location.protocol!=='file:'){
      const {directory,resolveId}=await import('./profiles.mjs'),map=await directory()
      ids=ids.map(id=>resolveId(map,id))
    }
    if(new Set(ids).size!==ids.length)return notify('Two IDs refer to the same plant. Select only one.')
    let synced=0
    for(const [i,row] of selected.entries()){
      const ok=await save(ids[i],row.reading)
      pending=pending.filter(p=>p!==row);row.check.disabled=true;row.check.checked=false
      row.line.append(ok?' · Synced':' · Pending sync');if(ok)synced++
      meter(100*(i+1)/selected.length,'Saving '+(i+1)+' / '+selected.length)
    }
    commit.hidden=!pending.length;notify(synced+' of '+selected.length+' synced. Pending readings retry automatically.')
  })
}

$('file').onchange=()=>scanFile($('file').files[0])
manualMask.hidden=true
manualMask.setAttribute('aria-label','Color map, tap green leaves to count')
canvas.setAttribute('aria-label','Original')
canvas.after(manualMask)
const resetMarks=leafCounter(manualMask,$('view'),count=>{
  if(!latest)return
  latest.leaves=count||estimate
  text('leaves',latest.leaves)
})
saveReading.onclick=()=>{
  if(!latest)return
  rangeNote.textContent=batch.length?'Starting ID · '+showBatch().join(', '):''
  $('identity').showModal()
  $('plantId').select()
}
if(window.parent!==window){
  document.body.classList.add('embedded')

  window.addEventListener('sezhil-photo',event=>scanFile(event.detail.file||event.detail,event.detail.marks))
  window.addEventListener('pause-preview',()=>{if(stream)clear()})
}
$('tag').onsubmit=async e=>{
  e.preventDefault()
  const id=$('plantId').value.toUpperCase()
  if(!validId(id))return
  const reading=latest
  const group=batch
  const ids=group.length?showBatch():[id]
  if(!ids.length){rangeNote.textContent='Check the starting plant number';return}
  let sources=ids
  if(location.protocol!=='file:'){
    try{
      const {directory,resolveId}=await import('./profiles.mjs')
      const map=await directory()
      sources=ids.map(code=>resolveId(map,code))
      if(new Set(sources).size!==ids.length){rangeNote.textContent='IDs overlap. Choose another starting number.';return}
    }catch{
      $('plantId').setCustomValidity('Reconnect to check the plant ID, then retry.')
      $('plantId').reportValidity()
      $('plantId').setCustomValidity('')
      return
    }
  }
  if(reading&&reading===latest&&group===batch&&$('identity').open){
    $('identity').close();saveReading.hidden=true
    const time=Date.now()
    const results=await Promise.all(sources.map((key,i)=>save(key,group[i]?.reading||reading,time)))
    if(reading===latest)notify(results.filter(Boolean).length+' of '+results.length+' synced. Pending readings retry automatically.')
  }
}
$('cancel').onclick=()=>$('identity').close()
$('identity').onclose=()=>{latest=null;if($('plant').textContent==='Unsaved'){show(null);notify('Scan discarded. Drag over one plant to retry.')}}
$('cloudBtn').onclick=()=>$('history').scrollIntoView()
$('download').onclick=()=>{
  const keys=['id','time','condition','confidence','stage','health','moisture','greenPct',...Object.keys(shapes),'regions']
  const lines=records.map(r=>{const clean=payload(r);return keys.map(k=>k==='condition'?diseaseLabel(clean):k==='confidence'&&!clean.regions?'':clean[k]).join(',')})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([[keys.join(','),...lines].join('\n')],{type:'text/csv'}))
  a.download='sezhil-scans.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
window.addEventListener('pagehide',clear)
history()
const drain=retryQueue()
let retrying=false
async function retryPending(){
  if(retrying||!navigator.onLine)return
  retrying=true
  try{
    await drain(records,sync)
  }finally{retrying=false}
}
window.addEventListener('online',retryPending)
setInterval(retryPending,60000)
retryPending()
if(location.origin==='http://127.0.0.1:8765'){
  const device=await fetch('./device',{cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():[]).catch(()=>[])
  if(!Array.isArray(device)||!device.length){
    if(headless)setTimeout(()=>location.reload(),15000)
  }else{
    station=await import('./station.mjs').catch(e=>{console.warn(e.message);return null})
    try{plants=await station.allocate(device)}
    catch(e){notify('Waiting for position assignment. Retrying in 30 seconds.');setTimeout(()=>location.reload(),30000);throw e}
    $('choose').hidden=true;if($('openFiles'))$('openFiles').hidden=true
    station.listen(()=>busy,id=>capture(true,id))
    text('scanText','Scan now');text('mode','Pi · every 5 min')
    next=Date.now()+interval
    setInterval(()=>{
      if(Date.now()>=next&&!busy){next=Date.now()+interval;capture(true)}
      text('mode','Pi · next in '+Math.ceil((next-Date.now())/1000)+'s')
    },1000)
    capture(true)
  }
}

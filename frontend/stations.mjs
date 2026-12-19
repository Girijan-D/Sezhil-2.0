import {observe,live} from '../live.mjs'
import {greenLayer,leafCounter,scanMeter} from '../scan.mjs?rev=d7c310b'
import {command} from './operator.mjs'
import {$,fmt,protect,notify} from './table.mjs'

const canvases=[$('original'),$('mask')]
const progress=scanMeter($('toggle-view').parentElement)
let marked=0
const resetLeaves=leafCounter($('mask'),$('mask').closest('.frames'),count=>{
  marked=count
  $('save-leaves').hidden=!count
  $('save-leaves').textContent='Save '+count+' marked '+(count===1?'leaf':'leaves')
})
export function markedLeaves(){return {count:marked,time:frameTime,station:station?.key}}
const retiredStation='c5925ebe387eba32'
let station,stations=[],stopCloud,manualCamera=false,frameTime=0,version=0,request,choose
const active=s=>s&&navigator.onLine&&Date.now()-s.seen<125000
let cloudMessage='Checking the latest Firebase preview…'
function clear(){
  cloudMessage='Checking the latest Firebase preview…'
  resetLeaves(false);version++;frameTime=0
  for(const c of canvases){c.hidden=true;c.width=c.height=0}
}
async function display(frame){
  if(!frame||frame.time<=frameTime)return
  const seq=version,bitmap=await createImageBitmap(new Blob([frame.bytes],{type:'image/jpeg'}))
  try{
    // A new heartbeat, a failed decode or a partial transfer must leave
    // both views intact. Resizing clears each old canvas before drawing.
    if(seq!==version||frame.time<=frameTime)return
    for(const c of canvases){
      c.width=bitmap.width;c.height=bitmap.height
      const ctx=c.getContext('2d')
      ctx.drawImage(bitmap,0,0)
      if(c.id==='mask'){
        const data=ctx.getImageData(0,0,c.width,c.height)
        greenLayer(data.data);ctx.putImageData(data,0,0);data.data.fill(0)
      }
      c.hidden=false
    }
    frameTime=frame.time;resetLeaves(true)
    if(!window.getApiBase()){
      $('node1-preview').hidden=true
    }
    tick()
  }finally{bitmap.close()}
}
function tick(){
  const online=active(station)
  const current=online&&frameTime>=station.frameTime
  if(!window.getApiBase()){
    $('hw-status-title').textContent=online?'Pi online':'Pi offline'
    $('hw-status-dot').classList.toggle('offline',!online)
    $('hw-status-dot').classList.toggle('online',!!online)
    $('hw-status-sub').textContent=station?'Last contact · '+fmt(station.seen):'Waiting for a station'
    $('mode-pill').className='dataset-mode-pill '+(online?'mode-live':'mode-offline')
    $('node1-badge').className='node-badge '+(online?'online':'offline')
    $('node1-badge').textContent=online?'Online':'Offline'
    $('node1-time').textContent=station?.frameTime?fmt(station.frameTime):'—'
    $('node1-dataset').textContent='0'
    $('ai-insight-3-title').textContent=$('hw-status-title').textContent
    $('ai-insight-3-desc').textContent=$('hw-status-sub').textContent
    $('mode-pill').textContent=online?'PI ONLINE':'LOCAL SCANNING'
    $('mode-desc').textContent=online?'Automatic captures every five minutes. Scan now requests an extra reading.':'Pi offline. You can still scan a photo on this device.'
  }
  $('online').textContent=online?'Pi online':'Pi offline'
  $('online').className='badge '+(online?'green':'')
  $('seen').textContent=station?'Last contact · '+fmt(station.seen):'No Pi connected'
  $('frameState').textContent=frameTime?
    (current?'Captured · ':'Last Firebase preview · ')+fmt(frameTime):
    station?cloudMessage:'Waiting for a camera station'
  const minutes=Math.max(0,Math.floor((Date.now()-frameTime)/60000))
  $('frameAge').textContent=!frameTime?'':minutes===0?'Just now':minutes<60?minutes+' min ago':
    minutes<1440?Math.floor(minutes/60)+' h ago':Math.floor(minutes/1440)+' d ago'
  if(request){
    const reply=station?.ack===request.nonce&&station.result
    const messages={saved:'Scan saved.',pending:'Scan queued on the Pi.',rejected:'Scan needs review.',error:'Camera capture failed.'}
    if(messages[reply]||Date.now()-request.time>110000){
      notify(messages[reply]||'No reply from the Pi. Check its connection.')
      request=null
    }
  }
  $('request').disabled=!online||!!request
  $('camera').disabled=!!request
  const fresh=station?.frameTime&&Date.now()-station.frameTime<120000
  if(request&&station?.frameTime===request.previous){
    if(station?.ack===request.nonce)progress(20,'Pi focusing')
    else progress(5,'Waiting for Pi')
  }else if(!fresh||!online)progress(null)
  else if(station.accepted<0)progress(current?65:35,'Photo taken · MediaPipe scanning')
  else progress(100,station.accepted?'Photo taken · Scan complete':'Photo taken · Review needed')
}
function select(){
  const current=stations.find(s=>s.key===$('camera').value)||stations[0]
  if(current?.key!==station?.key){
    stopCloud?.();stopCloud=null;clear()
  }
  station=current
  if(station&&!stopCloud){
    const selected=station.key
    let closed=false, unsubscribe
    stopCloud=()=>{closed=true;unsubscribe?.()}
    function failed(error){
      if(closed)return
      cloudMessage=error?.code==='permission-denied'?'Firebase denied access to the saved preview.':'Firebase preview unavailable. Check the connection.'
      tick()
    }
    live().then(({f,db})=>{
      if(closed)return
      unsubscribe=f.onSnapshot(f.doc(db,'previews',selected),{includeMetadataChanges:true},snap=>{
        if(closed)return
        const data=snap.data(), bytes=data?.image?.toUint8Array?.()
        if(bytes?.length&&Number.isSafeInteger(data.time)){
          display({time:data.time,bytes}).catch(()=>{if(!closed){cloudMessage='Saved preview could not be decoded.';tick()}})
        }else{
          cloudMessage='No saved preview yet. Waiting for the station to upload a capture.'
          tick()
        }
      },failed)
    }).catch(failed)
  }
  const hardware=$('hardware')
  hardware.replaceChildren()
  if(station){
    const free=Number.isSafeInteger(station.freeBytes)?station.freeBytes:-1
    const metrics=[
      ['CPU',station.cpu,'%'],['Temp',station.temp/10,'°C'],['RAM',station.ram,'%'],
      free>=1e9?['Storage free',free/1e9,' GB']:['Storage free',free/1e6,' MB'],
      ['Network',station.kbps,' kb/s'],['Scan',station.lastScan/1000,' s']
    ]
    for(const [label,value,unit] of metrics){
      const block=document.createElement('span'),b=document.createElement('b')
      b.textContent=value>=0?Number(value.toFixed(1))+unit:'—'
      block.append(label+' ',b);hardware.append(block)
    }
  }
  tick();choose(station)
}
export function cameras(fn){
  choose=fn
  observe('stations',data=>{
    const id=station?.key
    stations=data.filter(s=>s.key!==retiredStation).sort((a,b)=>b.seen-a.seen)
    $('camera').replaceChildren(...stations.map(s=>new Option('Pi · '+s.key.slice(-6),s.key)))
    if((manualCamera||active(station))&&stations.some(s=>s.key===id))$('camera').value=id
    $('camera').hidden=stations.length<2
    select()
  },()=>{notify('Pi status unavailable. Check your connection.');tick()})
  $('camera').onchange=()=>{manualCamera=true;select()}
  setInterval(tick,1000)
  document.addEventListener('visibilitychange',tick)
  window.addEventListener('pagehide',()=>{stopCloud?.();stopCloud=null;clear()})
  window.addEventListener('pageshow',e=>{if(e.persisted)select()})
  $('request').onclick=()=>{
    const target=station.key
    const label=document.createElement('label')
    label.innerHTML='Plant ID<input required maxlength="18" pattern="[Bb][0-9]{1,5}[Vv][0-9]{1,5}[Pp][0-9]{1,5}" value="B1V1P1">'
    protect('Scan now','Capture a frame on Pi · '+target.slice(-6)+'. Automatic scans will continue.','Request scan',async pw=>{
      const previous=station.frameTime
      const nonce=await command(target,label.firstElementChild.value.toUpperCase(),pw)
      request={nonce,time:Date.now(),previous}
      notify('Scan requested. Waiting for the Pi…');tick()
    },label)
  }
}

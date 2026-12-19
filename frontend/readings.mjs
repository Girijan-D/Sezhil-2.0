import {modelLabel,interval} from '../scan.mjs?rev=d7c310b'
import {observe} from '../live.mjs'
import {cameras,markedLeaves} from './stations.mjs?rev=undefined'
import {assign} from './assignment.mjs'
import {$,fmt,table,notify,code,diagnosis,advice,tone,status,percent,protect,left,clock} from './table.mjs?rev=3b7975a'

const show=table()
function reveal(open){
  const preview=document.querySelector('#pi-view .capture')
  preview.hidden=!open
  preview.style.display=open?'':'none'
  preview.parentElement.style.gridTemplateColumns=open?'':'minmax(0,1fr)'
  $('toggle-view').setAttribute('aria-expanded',String(open))
}
$('toggle-view').onclick=()=>reveal($('toggle-view').getAttribute('aria-expanded')!=='true')
$('to-readings').onclick=()=>$('records').scrollIntoView({block:'start'})
let rows=[],reading,station,selected
const timer=document.createElement('span')
timer.id='next-capture'
timer.setAttribute('role','timer')
timer.className='badge'
timer.style.fontVariantNumeric='tabular-nums'
timer.title='Estimated from the last automatic Pi capture. Scan now leaves the schedule running.'
$('request').before(timer)
const automaticTimes=new Map()
function nextCapture(){
  const now=Date.now()
  const online=station&&navigator.onLine&&now-station.seen<125000
  let label=station?'Next capture · Offline':'Next capture · Waiting'
  if(online){
    const last=automaticTimes.get(station.key)||station.frameTime
    const seconds=Math.ceil((last+interval-now)/1000)
    if(station.accepted<0&&station.frameTime&&now-station.frameTime<90000)label='Capture processing'
    else if(!last||seconds>interval/1000)label='Next capture · Waiting'
    else label=seconds>0?'Next capture ≈ '+clock(seconds):'Awaiting capture'
  }
  if(timer.textContent!==label)timer.textContent=label
}
nextCapture()
setInterval(nextCapture,1000)
document.addEventListener('visibilitychange',nextCapture)
$('save-leaves').onclick=()=>{
  const {time,count,station:key}=markedLeaves()
  const row=reading
  if(!row||row.station!==key||row.time!==time||row.leaves==null||!count){
    notify('Select a reading from this photo with a leaf estimate before saving.')
    return
  }
  protect('Update leaf count?',row.id+' · '+fmt(time)+' · '+row.leaves+' → '+count+' leaves','Save',async pw=>{
    await assign(row,row.id,pw,count)
    notify('Updated '+row.id+' to '+count+' leaves.')
  })
}
function countdown(){
  if(reading?.assignment!=='default')return
  const seconds=left(reading.time)
  $('pending').textContent=reading.id+(seconds?' · '+clock(seconds)+' remaining':' · Default ID')
  $('explanation').textContent=seconds?'Saved automatically. Confirm this ID or enter a different one.':'Saved with the default ID. You can still edit this reading.'
}
function display(row){
  const changed=!row||!reading||code(reading)!==code(row)||row.id!==reading.id
  reading=row
  $('allocation').hidden=row?.assignment!=='default'
  if(changed)$('newID').value=row?.id||''
  countdown()
  $('plant').textContent=row?.id||'No reading yet'
  $('when').textContent=row?[row.source,fmt(row.time)].filter(Boolean).join(' · '):'Waiting for a scan'
  if($('health-bar')){
    $('health-bar').hidden=!Number.isFinite(row?.health)
    $('health-bar').value=row?.health??0
  }
  if($('soil-est'))$('soil-est').textContent=Number.isFinite(row?.moisture)?'≈ '+row.moisture+'%':'—'
  if($('val-soil'))$('val-soil').textContent=Number.isFinite(row?.moisture)?'≈ '+row.moisture+'%':'—'
  $('score').textContent=percent(row?.health)
  $('status').textContent=row?status(row):'Awaiting scan'
  $('status').className='badge '+(row?tone(row):'')
  if($('result-stage')){
    $('result-stage').textContent=row?.stage??'—'
    $('result-pigment').textContent=percent(row?.greenPct)
    for(const key of ['leaves','tomatoes','flowers','buds','fruits']){
      $('result-'+key).textContent=row?.[key]??'—'
    }
  }else{
  $('metrics').replaceChildren()
  const values={Stage:row?.stage,Leaves:row?.leaves,Green:percent(row?.greenPct),Tomatoes:row?.tomatoes,Fruits:row?.fruits,Flowers:row?.flowers,Buds:row?.buds,Regions:row?.regions}
  for(const [key,value] of Object.entries(values)){
    const label=document.createElement('div'),item=document.createElement('b')
    item.textContent=value??'—'
    label.append(key,item);$('metrics').append(label)
  }
  }
  $('disease').textContent=row?diagnosis(row):'No diagnosis yet'
  $('confidence').textContent=modelLabel(row)
  $('advice').textContent=row?advice(row):'Results will appear here after a scan.'
}
function refresh(){
  const latest=rows.find(r=>r.station===station?.key&&r.source==='Pi')||rows[0]
  const chosen=rows.find(r=>code(r)===selected)
  if(!chosen)selected=null
  display(chosen??latest)
}
$('allocate').onsubmit=e=>{
  e.preventDefault()
  const row=reading,id=$('newID').value.toUpperCase()
  protect('Confirm plant ID',fmt(row.time)+' · '+row.id+' → '+id,'Save ID',async pw=>{
    await assign(row,id,pw)
    notify('Saved '+id+' · '+fmt(row.time))
  })
}
window.addEventListener('reading',e=>{
  reveal(true);selected=code(e.detail);display(e.detail)
  document.querySelector('.diagnosis')?.scrollIntoView()
})
setInterval(countdown,1000)
let unsubscribe,checkTimer
function syncState(label,state='checking'){
  clearTimeout(checkTimer)
  const badge=$('server-status-badge')
  badge.className='server-status '+state
  badge.textContent=label
  $('refresh-btn').disabled=label==='Connecting…'
}
function reconnecting(){
  if(!navigator.onLine)return syncState('Offline','offline')
  syncState('Connecting…')
  checkTimer=setTimeout(()=>syncState('Reconnecting…'),8000)
}
function connect(){
  unsubscribe?.()
  reconnecting()
  unsubscribe=observe('latest',renderLatest,()=>{
    syncState('Unavailable','offline')
    $('count').textContent='Could not sync readings. Check your connection and press Refresh.'
  },reconnecting)
}
window.addEventListener('offline',()=>syncState('Offline','offline'))
window.addEventListener('online',connect)
$('refresh-btn').addEventListener('click',connect)
connect()
function renderLatest(data){
  syncState('Synced','online')
  const previous=rows[0]?.time
  rows=data.map(({key,...r})=>r).sort((a,b)=>b.time-a.time)
  for(const row of rows)if(row.source==='Pi'&&row.station&&row.assignment==='default'){
    automaticTimes.set(row.station,Math.max(row.time,automaticTimes.get(row.station)||0))
  }
  nextCapture()
  if(rows[0]?.time>(previous??0))selected=null
  const scores=rows.map(row=>row.health).filter(Number.isFinite)
  if(!window.getApiBase()){
    const score=scores.length?Math.round(scores.reduce((a,b)=>a+b,0)/scores.length):null
    const pi=rows.find(row=>row.source==='Pi')
    $('node1-disease').textContent=pi?diagnosis(pi):'—'
    $('node1-health').textContent=percent(pi?.health)
    $('val-health').textContent=percent(score)
    $('gauge-fill').setAttribute('stroke-dashoffset',267*(1-(score||0)/100))
    $('val-health-status').textContent=scores.length?scores.length+' scored':'Awaiting readings'
    $('ai-insight-1-title').textContent=rows.length?diagnosis(rows[0]):'MediaPipe leaf screening'
    $('ai-insight-1-desc').textContent=rows.length?advice(rows[0]):'Scan a tomato leaf to see its diagnosis.'
  }
  show(rows);refresh()
}
cameras(s=>{
  if(station?.key!==s?.key)selected=null
  station=s;nextCapture();refresh()
})

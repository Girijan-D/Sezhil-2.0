import {observe} from '../live.mjs'
import {cameras} from './stations.mjs'
import {assign} from './assignment.mjs'
import {$,fmt,table,notify,code,diagnosis,advice,tone,status,percent,protect,left,clock} from './table.mjs'

const show=table()
let rows=[],reading,station,selected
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
  $('when').textContent=row?fmt(row.time):'Waiting for a scan'
  $('score').textContent=percent(row?.health)
  $('status').textContent=row?status(row):'Waiting'
  $('status').className='badge '+(row?tone(row):'')
  $('metrics').replaceChildren()
  const values={Stage:row?.stage,Leaves:row?.leaves,Green:percent(row?.greenPct),Tomatoes:row?.tomatoes,Fruits:row?.fruits,Flowers:row?.flowers,Buds:row?.buds,Regions:row?.regions}
  for(const [key,value] of Object.entries(values)){
    const label=document.createElement('div'),item=document.createElement('b')
    item.textContent=value??'—'
    label.append(key,item);$('metrics').append(label)
  }
  $('disease').textContent=row?diagnosis(row):'Diagnosis pending'
  $('confidence').textContent=row?.condition>=0?row.confidence+'% model score':''
  $('advice').textContent=row?advice(row):'Results will appear here after a scan.'
}
function refresh(){
  const latest=rows.find(r=>r.station===station?.key&&r.source==='Pi')||rows[0]
  const chosen=rows.find(r=>code(r)===selected)
  if(!chosen)selected=null
  display(selected?chosen:latest)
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
  selected=code(e.detail);display(e.detail)
  document.querySelector('.diagnosis')?.scrollIntoView()
})
setInterval(countdown,1000)
observe('latest',data=>{
  const previous=rows[0]?.time
  rows=data.map(({key,...r})=>r).sort((a,b)=>b.time-a.time)
  if(rows[0]?.time>previous)selected=null
  show(rows);refresh()
},()=>{$('count').textContent='Could not load readings. Check your connection and reload.'})
cameras(s=>{
  if(station?.key!==s?.key)selected=null
  station=s;refresh()
})

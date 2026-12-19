import * as screening from '../scan.mjs?rev=d7c310b'
import {conditions,diseaseLabel,interval,scanAdvice} from '../scan.mjs?rev=d7c310b'
import {observe} from '../live.mjs'
import {assign,removeRecord} from './assignment.mjs'

export const $=id=>document.getElementById(id)
export const fmt=time=>new Date(time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'medium'})
export const left=time=>Math.max(0,Math.ceil((time+interval-Date.now())/1000))
export const clock=seconds=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
export const code=r=>(r.origin||r.id)+'-'+r.time
export const diagnosis=diseaseLabel
export const advice=scanAdvice

// Use the saved diagnosis, including review candidates with condition -1.
const followUp=[
  'Inspect nearby plants for water-soaked spots. Avoid wetting the foliage while checking.',
  'Check older leaves for rings and photograph any spread to the next leaf.',
  'Inspect the undersides and nearby plants today. Ask an agronomist to confirm rapidly spreading lesions promptly.',
  'Check leaf undersides for olive growth and review airflow around the plant.',
  'Inspect lower leaves for spots with dark rims and photograph both sides.',
  'Look under leaves with a hand lens and inspect nearby plants for webbing.',
  'Photograph the ring pattern and compare lower and upper leaves before treatment.',
  'Check nearby plants for curling and inspect leaf undersides for whiteflies.',
  'Check new growth for mottling and clean tools between plants.'
]
function recommendation(r){
  const index=r.condition>=0?r.condition:conditions.findIndex(([label])=>label===(r.reason||r.diagnosis))
  if(followUp[index])return followUp[index]
  if(index!==9&&r.regions&&r.health!=null&&r.health<99)return 'Photograph both sides of the affected leaf and check for spreading damage.'
  return ''
}
export const status=r=>r.condition<0?'Needs review':r.condition===9?'Healthy':'Symptoms'
export const tone=r=>r.condition<0?'amber':r.condition===9?'green':'red'
export const percent=n=>n==null?'—':n+'%'
export function notify(message){
  $('notice').hidden=!message
  $('notice').textContent=message
}
function node(tag,value,cls){
  const el=document.createElement(tag)
  el.textContent=value??'—'
  if(cls)el.className=cls
  return el
}
export function protect(title,detail,action,task,extras){
  const dialog=$('confirm'),button=$('proceed')
  $('action').textContent=title
  $('detail').textContent=detail
  $('extras').replaceChildren(...(extras?[extras]:[]))
  $('access').value=$('error').textContent=''
  button.textContent=action
  button.className=action==='Delete'?'danger':''
  button.disabled=false
  $('cancel').onclick=()=>dialog.close()
  dialog.onclose=()=>{$('access').value='';$('protected').onsubmit=null}
  $('protected').onsubmit=async e=>{
    e.preventDefault()
    button.disabled=$('cancel').disabled=true
    dialog.oncancel=e=>e.preventDefault()
    $('error').textContent=''
    const password=$('access').value
    $('access').value=''
    try{await task(password);dialog.close()}
    catch(err){$('error').textContent=err.message;$('access').focus()}
    finally{button.disabled=$('cancel').disabled=false;dialog.oncancel=null}
  }
  dialog.showModal()
  $('access').focus()
}
const columns=['id','stage','health','greenPct','leaves','tomatoes','fruits','flowers','buds','regions','station','source']
function dateString(time){
  const date=new Date(time)
  return new Date(time-date.getTimezoneOffset()*60000).toISOString().slice(0,10)
}
export function report(data,names=new Map()){
  const rows=[['Plant ID','Plant name','Scanned (UTC)','Assignment','Status','Diagnosis','Remedy','Model score (%)','Details','Health (%)','Moisture estimate (%)','Green (%)','Stage','Leaves','Verified leaves','Tomatoes','Fruits','Flowers','Buds','Regions','Source','Station','Record']]
  for(const r of data)rows.push([r.id,names.get(r.id),new Date(r.time).toISOString(),r.assignment||'Recorded',status(r),diagnosis(r),screening.remedy?.(r)||recommendation(r),
    r.regions?r.confidence:'',advice(r),r.health,r.moisture,r.greenPct,r.stage,r.leaves,r.verifiedLeaves?'Yes':'',
    r.tomatoes,r.fruits,r.flowers,r.buds,r.regions,r.source,r.station,code(r)])
  const quote=value=>'"'+String(value??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
  return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')
}
const defaultHeaders=['Plant ID','Scanned','Status','Diagnosis','Health','Leaves','Stage','Green','Tomatoes','Fruits','Flowers','Buds','Regions','Source','Actions']
// Both tables share the same public plant directory and clock.
const timers=new Map(),refreshTables=[]
let names=new Map()
function tick(){
  for(const [el,time] of timers){
    const seconds=left(time)
    el.textContent=seconds?'Assign · '+clock(seconds):'Default ID'
    if(!seconds||!el.isConnected)timers.delete(el)
  }
}
export function table(history=false){
  const headers=history?['Plant no.','Scanned date and time','Device','Health','No. of leaves','Health percentage','Moisture (est.)','Pigmentation','Disease probability','Diagnosis','Remedy','Growth stage','Actions']:defaultHeaders
  const tablePart=id=>$(history?"history-"+id:id)
  const body=tablePart('rows')
  const head=document.createElement('tr')
  body.closest('table').createTHead().replaceChildren(head)
  for(const label of headers)head.append(node('th',label,label==='Actions'?'actions':''))
  let data=[],filtered=[],editing
  function edit(r,tr){
    editing=code(r)
    const cell=document.createElement('td'),line=document.createElement('tr')
    cell.colSpan=headers.length
    cell.className='editor'
    cell.innerHTML='<form method="post"><label>Plant ID<input name="plant" required maxlength="18" pattern="[Bb][0-9]{1,5}[Vv][0-9]{1,5}[Pp][0-9]{1,5}"></label><label>Plant name<input name="nickname" maxlength="60" placeholder="Optional"></label><label>Leaves<input name="leaves" required type="number" min="0" max="10000"></label><button>Save</button><button type="button" class="ghost">Cancel</button></form>'
    const form=cell.firstChild
    form.elements.plant.value=r.id
    form.elements.nickname.value=names.get(r.id)||''
    form.elements.plant.oninput=()=>{form.elements.nickname.value=names.get(form.elements.plant.value.toUpperCase())||''}
    form.elements.leaves.value=r.leaves??''
    if(!history||r.leaves==null){
      form.elements.leaves.disabled=true
      form.elements.leaves.parentElement.hidden=true
    }
    form.lastChild.onclick=()=>{editing=null;render()}
    form.onsubmit=e=>{
      e.preventDefault()
      const id=form.elements.plant.value.toUpperCase()
      const leaves=form.elements.leaves.disabled?r.leaves:Number(form.elements.leaves.value)
      const name=form.elements.nickname.value.trim()
      const rename=name!==(names.get(id)||'')
      const note=rename?' This updates the public name for all readings of '+id+'.':''
      protect('Save reading',fmt(r.time)+' · '+r.id+' → '+id+note,'Save',async pw=>{
        await assign(r,id,pw,leaves,rename?{before:names.get(id)||'',name}:null)
        editing=null
        notify('Saved '+id+' · '+fmt(r.time))
        render()
      })
    }
    line.append(cell);tr.after(line)
    return line
  }
  function render(){
    const query=history?$('search').value.toLowerCase().trim().split(/\s+/):[]
    filtered=data.filter(r=>{
      if(!query[0])return true
      const text=[names.get(r.id),...columns.map(k=>r[k]),fmt(r.time),dateString(r.time),status(r),diagnosis(r),r.assignment].join(' ').toLowerCase()
      return query.every(word=>text.includes(word))
    })
    tablePart('count').textContent=(history?filtered.length+' of '+data.length+' records':'One per plant · '+data.length+' total')
    if(history)$('download').disabled=!filtered.length
    const fragment=document.createDocumentFragment()
    for(const r of filtered){
      const tr=document.createElement('tr'),id=node('td','')
      if(r.assignment==='default')tr.className='unassigned'
      const focus=node('button',r.id,'link')
      focus.onclick=()=>{if(history)toggle();else window.dispatchEvent(new CustomEvent('reading',{detail:r}))}
      id.append(focus)
      if(names.get(r.id))id.append(node("small",names.get(r.id),"nickname"))
      if(r.assignment==='default'){
        const timer=node('small','','timer')
        timers.set(timer,r.time);id.append(timer)
      }
      const stamp=node('td',new Date(r.time).toLocaleDateString(undefined,{dateStyle:'medium'}))
      stamp.append(node('small',new Date(r.time).toLocaleTimeString()))
      const state=node('td',''),dx=node('td',diagnosis(r))
      state.append(node('span',status(r),'badge '+tone(r)))
      const more=document.createElement('details')
      const score=''
      const summary=node('summary',score?score+' · Details':'Review details')
      more.append(summary,node('p',advice(r)))
      const action=history&&(screening.remedy?.(r)??recommendation(r))
      const healthText=Number.isFinite(r.health)?percent(r.health):'Unavailable'
      if(history){
        dx.style.whiteSpace='normal'
        dx.style.minWidth='15rem'
        dx.style.maxWidth='22rem'
        state.append(node('strong','Health · '+healthText,'mobile'),node('small',diagnosis(r),'mobile'))
        if(action){
          const note=node('small','')
          note.append(node('strong','Remedy'),node('div',action))

          const compact=note.cloneNode(true)
          compact.className='mobile'
          state.append(compact)
        }
      }
      dx.append(more)
      if(history){
        const device=node('td',r.source==='Pi'?'Pi '+(r.station?.slice(-6)||''):'Manual')
        const leaves=node('td',r.leaves)
        if(r.verifiedLeaves)leaves.append(node('small','Verified'))
        const probability=node('td','Unavailable')
        probability.title='The classifier has no calibrated disease probabilities.'
        const moisture=node('td',Number.isFinite(r.moisture)?'≈ '+percent(r.moisture):'—')
        moisture.title='Approximate visual soil wetness index from soil darkness relative to foliage. Uncalibrated. A dash means insufficient visible soil.'
        const healthCell=node('td',healthText)
        if(Number.isFinite(r.health)){
          const meter=document.createElement('progress')
          meter.max=100;meter.value=r.health;meter.setAttribute('aria-label','Visible health')
          meter.style.cssText='display:block;width:70px;height:8px;accent-color:#059669'
          healthCell.append(meter);device.append(meter.cloneNode(true))
        }
        // Show the same estimates in mobile details.
        const info=node('details','','mobile')
        info.append(node('summary','All details'))
        for(const value of [status(r),'Leaves · '+(r.leaves??'—'),'Stage · '+r.stage,'Pigmentation · '+percent(r.greenPct),'Moisture · '+moisture.textContent,'Disease probability · '+probability.textContent,advice(r)])info.append(node('p',value))
        while(state.querySelector('.mobile'))device.append(state.querySelector('.mobile'))
        device.append(info)
        more.append(node('p','Tomatoes '+(r.tomatoes??'—')+' · Fruits '+(r.fruits??'—')+' · Flowers '+(r.flowers??'—')+' · Buds '+(r.buds??'—')))
        const care=node('td',action||'—')
        care.style.whiteSpace='normal'
        care.style.minWidth='16rem'
        care.style.maxWidth='22rem'
        tr.append(id,stamp,device,state,leaves,healthCell,moisture,node('td',percent(r.greenPct)),probability,dx,care,node('td',r.stage))
      }else{
      tr.append(id,stamp,state,dx)
      for(const val of [history?healthText:percent(r.health),r.leaves,r.stage,percent(r.greenPct),r.tomatoes,r.fruits,r.flowers,r.buds,r.regions,r.source])tr.append(node('td',val))
      if(r.verifiedLeaves)tr.children[5].append(node('small','Verified'))
      const mobile=node('details','','mobile')
      mobile.append(node('summary','All details'))
      for(const field of Array.from(tr.children).slice(3)){
        const label=headers[field.cellIndex]
        const value=field.cellIndex===3?[diagnosis(r),score].filter(Boolean).join(' · '):field.textContent
        mobile.append(node('p',label+' · '+value))
      }
      mobile.append(node('p',advice(r)))
      state.append(mobile)
      }
      id.append(node('small',fmt(r.time),'mobile'))
      const actions=node('td','','actions'),button=node('button','Edit','link')
      function toggle(){
        if(editing===code(r)){editing=null;render();return}
        body.querySelector('.editor')?.parentNode.remove()
        const line=edit(r,tr)
        line.closest('.overflow').scrollLeft=0
        line.querySelector('input').select()
      }
      button.onclick=toggle;actions.append(button)
      if(history){
        const remove=node('button','Delete','link warn')
        remove.onclick=()=>protect('Delete this reading?',r.id+' · '+fmt(r.time)+' · '+code(r)+'. This permanently removes this scan.','Delete',async pw=>{
          await removeRecord(r,pw)
          data=data.filter(item=>code(item)!==code(r))
          render();notify('Deleted '+r.id+' · '+fmt(r.time))
        })
        actions.append(remove)
      }
      tr.append(actions);fragment.append(tr)
      if(editing===code(r))edit(r,tr)
    }
    body.replaceChildren(fragment);tick()
    tablePart('empty').hidden=!!filtered.length
    tablePart('empty').textContent=data.length?'No readings match your search.':'No scans recorded yet.'
  }
  if(history){
    $('search').oninput=()=>{editing=null;render()}
    $('download').onclick=()=>{
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([report(filtered,names)],{type:'text/csv;charset=utf-8'}))
      link.download='sezhil-'+dateString(Date.now())+'.csv'
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
    }
  }
  function update(readings){
    const previous=body.querySelector('form')
    const draft=previous&&[previous.elements.plant.value,previous.elements.leaves.value,previous.elements.nickname.value,document.activeElement?.name]
    data=readings.sort((a,b)=>b.time-a.time||a.id.localeCompare(b.id))
    render()
    const form=body.querySelector('form')
    if(form&&draft){
      form.elements.plant.value=draft[0];form.elements.leaves.value=draft[1]
      form.elements.nickname.value=draft[2]
      if(draft[3])form.elements[draft[3]]?.focus()
    }
  }
  if(!refreshTables.length){
    setInterval(tick,1000)
    observe('profiles',list=>{
      names=new Map(list.map(p=>[p.key,p.name]))
      for(const refresh of refreshTables)refresh()
    },()=>notify('Plant names unavailable.'))
  }
  refreshTables.push(()=>{if(data.length)update(data)})
  return update
}

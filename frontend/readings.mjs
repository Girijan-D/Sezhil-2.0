import {directory,label} from '../profiles.mjs'
import {conditions} from '../scan.mjs'
import './stations.mjs'
const output=document.querySelector('#plant-output')
const status=document.querySelector('#plant-status')
const more=document.querySelector('#plant-next')
const back=document.querySelector('#plant-back')
const refresh=document.querySelector('#plant-refresh')
const pages=['']
let next='',busy=false
async function loadPage(){
  if(busy)return
  busy=true
  more.disabled=back.disabled=refresh.disabled=true
  const url=new URL('https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents/latest')
  url.searchParams.set('pageSize','20')
  if(pages.at(-1))url.searchParams.set('pageToken',pages.at(-1))
  try{
    const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)})
    if(!response.ok)throw Error()
    const data=await response.json()
    const names=await directory().catch(()=>new Map())
    next=data.nextPageToken||''
    const rows=(data.documents||[]).map(doc=>Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,v.stringValue??Number(v.integerValue)])))
    output.replaceChildren()
    for(const r of rows.sort((a,b)=>b.time-a.time)){
      const row=document.createElement('tr')
      for(const value of [r.id,new Date(r.time).toLocaleString(),conditions[r.condition]?.[0]||'Uncertain',r.health==null?'—':r.health+'%',r.stage,r.leaves,r.tomatoes,r.flowers,r.buds,r.fruits,r.greenPct+'%']){
        const td=document.createElement('td')
        td.textContent=value
        if(!row.children.length){
          const a=document.createElement('a')
          a.href='./plants.html?plant='+encodeURIComponent(r.id)
          a.textContent=label(names,r.id)
          td.replaceChildren(a)
        }
        if(row.children.length===2){
          const details=document.createElement('details')
          const label=document.createElement('summary')
          label.textContent=value==='Uncertain'?'Uncertain':value+' · '+r.confidence+'%'
          details.append(label,conditions[r.condition]?.[1]||'Retake a sharp close-up of a single leaf in even light.')
          details.style.cssText='white-space:normal;min-width:190px;max-width:270px;cursor:pointer'
          td.replaceChildren(details)
        }
        row.append(td)
      }
      output.append(row)
    }
    status.textContent=rows.length?'Page '+pages.length+' · Checked '+new Date().toLocaleTimeString():'Waiting for the first saved scan'
  }catch{
    status.textContent='Could not refresh. Displayed readings may be outdated.'
  }finally{
    more.disabled=!next;back.disabled=pages.length===1;refresh.disabled=busy=false
  }
}
more.onclick=()=>{pages.push(next);loadPage()}
back.onclick=()=>{pages.pop();loadPage()}
refresh.onclick=loadPage
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadPage()})
setInterval(()=>{if(!document.hidden)loadPage()},300000)
loadPage()

import {allDocs,decode,keyOf,directory} from './profiles.mjs'
const root='https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents/'
let id, pending, sending=false, checking=false, lastScan=-1, accepted=-1, frameTime=0
async function write(group,values){
  const fields={}
  for(const [key,value] of Object.entries(values))
    fields[key]=typeof value==='string'?{stringValue:value}:{integerValue:String(value)}
  const r=await fetch(root+group+'/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({fields}),signal:AbortSignal.timeout(18000),cache:'no-store'})
  if(!r.ok)throw Error(group+' upload failed: '+r.status)
}
async function flush(){
  if(!id||!pending||sending)return
  sending=true
  const frame=pending
  try{
    await write('previews',frame)
    frameTime=frame.captured
    if(frame===pending)pending=null
  }catch(e){console.warn(e.message)}
  finally{
    sending=false
    if(pending&&frame!==pending)flush()
  }
}
async function heartbeat(){
  if(checking)return
  checking=true
  try{
    const r=await fetch('./status',{cache:'no-store',signal:AbortSignal.timeout(6000)})
    if(!r.ok)throw Error('Pi sensors unavailable')
    const data=await r.json()
    id=data.id
    delete data.id
    await flush()
    await write('stations',{...data,seen:Date.now(),lastScan,accepted:pending?-1:accepted,frameTime,ack,result})
  }catch(e){console.warn(e.message)}
  finally{checking=false}
}
export function preview(photo,captured,targets){
  const canvas=document.createElement('canvas')
  canvas.width=Math.min(800,photo.width)
  canvas.height=Math.max(1,Math.round(photo.height*canvas.width/photo.width))
  canvas.getContext('2d').drawImage(photo,0,0,canvas.width,canvas.height)
  pending={captured,targets:targets.map(p=>p.id).join(','),jpeg:canvas.toDataURL('image/jpeg',.65).split(',')[1]}
  accepted=lastScan=-1
  flush().then(heartbeat)
}
export function finish(count,duration){
  accepted=count
  lastScan=Math.round(duration)
  heartbeat()
}
// One immutable reservation per numbered position. Create-only writes resolve
// races when two stations start together and select the same free number.
export async function allocate(device){
  if(!device.every((p,i)=>p.id==='B1V1P'+(i+1)))return device
  const local=await fetch('./status',{cache:'no-store'}).then(r=>r.json())
  const cacheKey='positions-'+local.id
  const saved=JSON.parse(localStorage.getItem(cacheKey)||'[]')
  if(saved.length>=device.length)return device.map((p,i)=>({...p,id:saved[i]}))
  const [docs,profiles]=await Promise.all([allDocs('positions'),directory()])
  const slots=new Map(docs.map(d=>[keyOf(d),decode(d).slot]))
  const used=new Set([...profiles.values()].map(p=>p.code))
  const assigned=[]
  let n=1
  for(let i=0;i<device.length;i++){
    const slot=local.id+'-'+(i+1)
    let code=[...slots].find(([,owner])=>owner===slot)?.[0]
    while(!code){
      if(n>99999)throw Error('No free position')
      const candidate='B1V1P'+n++
      if(slots.has(candidate)||used.has(candidate))continue
      const r=await fetch(root+'positions?documentId='+candidate,{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({fields:{slot:{stringValue:slot}}}),
        signal:AbortSignal.timeout(12000)})
      if(!r.ok){
        if(r.status!==409&&r.status!==403)throw Error('Position registration unavailable')
        const current=await fetch(root+'positions/'+candidate,{cache:'no-store'})
        if(!current.ok)throw Error('Cannot confirm assigned position')
        if(decode(await current.json()).slot!==slot)continue
      }
      code=candidate
      slots.set(code,slot)
    }
    assigned.push(code)
  }
  localStorage.setItem(cacheKey,JSON.stringify(assigned))
  return device.map((p,i)=>({...p,id:assigned[i]}))
}
let ack='',result='',polling=false
export function listen(isBusy,capture){
  async function poll(){
    if(!id||polling||isBusy())return
    polling=true
    try{
      const r=await fetch(root+'commands/'+id,{cache:'no-store',signal:AbortSignal.timeout(7000)})
      if(!r.ok)return
      const doc=await r.json(),nonce=doc.fields.nonce.stringValue
      const age=Date.now()-Date.parse(doc.updateTime)
      if(isBusy()||age>90000||age< -30000||nonce===ack||nonce===localStorage.getItem('last-'+id))return
      localStorage.setItem('last-'+id,nonce)
      ack=nonce
      result='capturing'
      heartbeat()
      result=await capture(doc.fields.plant.stringValue)||'error'
      while(checking)await new Promise(resolve=>setTimeout(resolve,300))
      heartbeat()
    }catch(e){console.warn(e.message)}
    finally{polling=false}
  }
  setInterval(poll,10000)
}
heartbeat()
setInterval(heartbeat,60000)
window.addEventListener('online',heartbeat)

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
    await write('stations',{...data,seen:Date.now(),lastScan,accepted:pending?-1:accepted,frameTime})
  }catch(e){console.warn(e.message)}
  finally{checking=false}
}
export function preview(photo){
  const canvas=document.createElement('canvas')
  canvas.width=Math.min(800,photo.width)
  canvas.height=Math.max(1,Math.round(photo.height*canvas.width/photo.width))
  canvas.getContext('2d').drawImage(photo,0,0,canvas.width,canvas.height)
  pending={captured:Date.now(),jpeg:canvas.toDataURL('image/jpeg',.65).split(',')[1]}
  accepted=lastScan=-1
  flush().then(heartbeat)
}
export function finish(count,duration){
  accepted=count
  lastScan=Math.round(duration)
  heartbeat()
}
heartbeat()
setInterval(heartbeat,60000)
window.addEventListener('online',heartbeat)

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

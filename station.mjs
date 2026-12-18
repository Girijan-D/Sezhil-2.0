import {allDocs,decode,keyOf,directory} from './profiles.mjs'
const root='https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents/'
const previewRoot=root+'previews/'
let previewToken, renewAt=0
async function writerToken(signal){
  if(previewToken && Date.now()<renewAt)return previewToken
  if(location.origin!=='http://127.0.0.1:8765')throw Error('Preview sign-in requires the local station')
  const config=await fetch('./previewcredentials.mjs',{signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),cache:'no-store',redirect:'error'})
  if(!config.ok)throw Error('Run setup-pi.py --pair-preview on the Pi and restart the scanner')
  const {apiKey,email,password,uid}=await config.json()
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(apiKey),{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true}),
    credentials:'omit',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])
  })
  if(!response.ok)throw Error('Pi preview sign-in failed')
  const session=await response.json()
  if(session.localId!==uid || !session.idToken)throw Error('Pi preview identity mismatch')
  renewAt=Date.now()+Math.max(0,Number(session.expiresIn)-120)*1000
  previewToken=session.idToken
  return previewToken
}
function base64(bytes){
  let text=''
  for(let i=0;i<bytes.length;i+=0x8000)text+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
  return btoa(text)
}
function waitForRetry(delay,signal){
  return new Promise(resolve=>{
    function done(){
      clearTimeout(timer)
      window.removeEventListener('online',done)
      signal.removeEventListener('abort',done)
      resolve()
    }
    const timer=setTimeout(done,delay)
    window.addEventListener('online',done)
    signal.addEventListener('abort',done)
    if(signal.aborted)done()
  })
}
async function uploadPreview(photo,time,signal){
  if(!id)throw Error('Station ID unavailable for preview upload')
  const canvas=document.createElement('canvas')
  canvas.width=Math.min(960,photo.width)
  canvas.height=Math.max(1,Math.round(photo.height*canvas.width/photo.width))
  try{
    canvas.getContext('2d').drawImage(photo,0,0,canvas.width,canvas.height)
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.74))
    canvas.width=canvas.height=0
    if(signal.aborted)return
    if(!blob)throw Error('Preview encoding failed')
    const bytes=new Uint8Array(await blob.arrayBuffer())
    try{
      for(const delay of [0,4000,15000,45000,90000]){
        if(delay)await waitForRetry(delay,signal)
        if(signal.aborted||Date.now()-time>=300000)return
        try{
          const token=await writerToken(signal)
          const r=await fetch(previewRoot+id,{method:'PATCH',credentials:'omit',redirect:'error',
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
            body:JSON.stringify({fields:{time:{integerValue:String(time)},image:{bytesValue:base64(bytes)}}}),
            signal:AbortSignal.any([signal,AbortSignal.timeout(18000)]),cache:'no-store'})
          if(r.ok)return
          if(r.status===401)previewToken=null
          throw Error('Preview upload failed: '+r.status)
        }catch(error){
          if(signal.aborted)return
          console.warn(error.message)
          if(delay===90000)throw error
        }
      }
    }finally{bytes.fill(0)}
  }finally{canvas.width=canvas.height=0}
}
let id, checking=false, queued=false, lastScan=-1, accepted=-1, frameTime=0
async function write(group,values){
  const fields={}
  for(const [key,value] of Object.entries(values))
    fields[key]=typeof value==='string'?{stringValue:value}:{integerValue:String(value)}
  const r=await fetch(root+group+'/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({fields}),signal:AbortSignal.timeout(18000),cache:'no-store'})
  // Older Firestore rules reject unfamiliar fields. Keep status available during rollout.
  if(r.status===403 && group==='stations' && 'freeBytes' in values){
    const {freeBytes,...legacy}=values
    return write(group,legacy)
  }
  if(!r.ok)throw Error(group+' upload failed: '+r.status)
}
async function statusSample(){
  const r=await fetch('./status',{cache:'no-store',signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error('Pi sensors unavailable')
  const data=await r.json()
  if(!/^[a-f0-9]{16}$/.test(data.id))throw Error('Invalid station ID')
  return data
}
async function heartbeat(){
  if(checking){queued=true;return}
  checking=true
  try{
    const data=await statusSample()
    id=data.id
    delete data.id
    await write('stations',{...data,seen:Date.now(),lastScan,accepted,frameTime,ack,result})
  }catch(e){console.warn(e.message)}
  finally{checking=false;if(queued){queued=false;heartbeat()}}
}
let currentPreview
export function preview(photo,captured){
  currentPreview?.abort()
  currentPreview=new AbortController()
  frameTime=captured
  accepted=lastScan=-1
  heartbeat()
  return uploadPreview(photo,captured,currentPreview.signal)
}
export const stationId=()=>id
export function finish(count,duration){
  accepted=count
  lastScan=Math.round(duration)
  heartbeat()
}
// One immutable reservation per numbered position. Create-only writes resolve
// races when two stations start together and select the same free number.
export async function allocate(device){
  id=(await statusSample()).id
  if(!device.every((p,i)=>p.id==='B1V1P'+(i+1)))return device
  const cacheKey='positions-'+id
  try{
    const saved=JSON.parse(localStorage.getItem(cacheKey))
    if(Array.isArray(saved)&&saved.length>=device.length&&new Set(saved).size===saved.length
      &&saved.every(code=>/^B1V1P[1-9][0-9]{0,4}$/.test(code))){
      return device.map((p,i)=>({...p,id:saved[i]}))
    }
  }catch{} // Recover invalid local positions from the station's reservations.
  const [docs,profiles]=await Promise.all([allDocs('positions'),directory()])
  const slots=new Map(docs.map(d=>[keyOf(d),decode(d).slot]))
  const used=new Set([...profiles.values()].map(p=>p.code))
  const assigned=[]
  let n=1
  for(let i=0;i<device.length;i++){
    const slot=id+'-'+(i+1)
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
        const current=await fetch(root+'positions/'+candidate,{cache:'no-store',signal:AbortSignal.timeout(12000)})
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
  heartbeat()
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
setInterval(heartbeat,60000)
window.addEventListener('online',heartbeat)

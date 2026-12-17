import {validId} from './scan.mjs'

export function payload(scan){
  if(!validId(scan.id))throw Error('Invalid plant ID')
  const clean={id:scan.id}
  if(scan.assignment==='default')clean.assignment='default'
  for(const key of ['time','leaves','tomatoes','flowers','buds','fruits','greenPct','health','condition','confidence','regions']){
    if(key==='health' && scan.condition===-1 && scan[key]==null)continue
    if(!Number.isSafeInteger(scan[key]))throw Error('Invalid measurement')
    clean[key]=scan[key]
  }
  if(!['Vegetative','Budding','Flowering','Fruiting','Ripening'].includes(scan.stage))throw Error('Invalid growth stage')
  return {...clean,stage:scan.stage,version:1}
}

export async function send(scan){
  const data=payload(scan)
  const fields={}
  for(const [key,value] of Object.entries(data)){
    fields[key]=typeof value==='string'?{stringValue:value}:{integerValue:String(value)}
  }
  const base='https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents'
  const write=(path,method)=>fetch(base+path,{
    method,headers:{'Content-Type':'application/json'},
    credentials:'omit',redirect:'error',body:JSON.stringify({fields}),
    signal:AbortSignal.timeout(20000)
  })
  const log=await write('/scans?documentId='+data.id+'-'+data.time,'POST')
  if(!log.ok && log.status!==409)throw Error('History upload failed')
  const path='/latest/'+data.id
  const current=await write(path,'PATCH')
  if(current.ok)return
  // An older queued reading must never replace a newer dashboard result.
  if(current.status===403){
    const check=await fetch(base+path,{cache:'no-store',signal:AbortSignal.timeout(10000)})
    if(check.ok && Number((await check.json()).fields.time.integerValue)>data.time)return
  }
  throw Error('Dashboard update failed')
}

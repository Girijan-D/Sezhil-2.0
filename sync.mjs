import {validId} from './scan.mjs'

export function payload(scan){
  if(!validId(scan.id))throw Error('Invalid plant ID')
  const clean={id:scan.id}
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
  const url='https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents/scans'
  const response=await fetch(url+'?documentId='+data.id+'-'+data.time,{
    method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',redirect:'error',body:JSON.stringify({fields}),
    signal:AbortSignal.timeout(20000)
  })
  if(!response.ok)throw Error('Firestore rejected the reading: '+response.status)
}

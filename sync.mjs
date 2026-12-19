import {conditions,validId} from './scan.mjs'

export function payload(scan){
  if(!validId(scan.id))throw Error('Invalid plant ID')
  const clean={id:scan.id}
  if(scan.assignment==='default')clean.assignment='default'
  const unknown=scan.stage==='Unknown'&&scan.condition===-1
  for(const key of ['time','condition','confidence','regions','leaves','tomatoes','flowers','buds','fruits','greenPct','health']){
    if(unknown&&!['time','condition','confidence','regions'].includes(key))continue
    if(key==='health' && scan.condition===-1 && scan[key]==null)continue
    if(!Number.isSafeInteger(scan[key]))throw Error('Invalid measurement')
    clean[key]=scan[key]
  }
  if(!unknown&&!['Sapling','Vegetative','Budding','Flowering','Fruiting','Ripening'].includes(scan.stage))throw Error('Invalid growth stage')
  if(!unknown&&Number.isInteger(scan.moisture)&&scan.moisture>=0&&scan.moisture<=100)clean.moisture=scan.moisture
  const dx=conditions[scan.condition]
  if(!dx&&scan.condition!==-1)throw Error('Invalid class')
  const reason=scan.reason||scan.diagnosis
  const lead=!unknown&&scan.regions>=3&&scan.confidence>=60&&conditions.slice(0,9).find(([name])=>name===reason)
  const diagnosis=dx?.[0]||lead?.[0]||(['Insufficient detail','No clear foliage','Tomato not confirmed','Analysis unavailable','Mixed symptoms'].includes(reason)?reason:'Mixed symptoms')
  const status=!dx?'Needs review':scan.condition===9?'Healthy':'Symptoms'
  const source=scan.source==='Pi'?'Pi':'Manual'
  if(source==='Pi'&&/^[a-f0-9]{16}$/.test(scan.station))clean.station=scan.station
  return {...clean,stage:scan.stage,version:1,source,status,diagnosis}
}

export async function send(scan){
  const data=payload(scan),fields={}
  for(const [key,value] of Object.entries(data)){
    fields[key]=typeof value==='string'?{stringValue:value}:{integerValue:String(value)}
  }
  const root='projects/sezhil-fefd0/databases/(default)/documents'
  const base='https://firestore.googleapis.com/v1/'+root
  const log={update:{name:root+'/scans/'+data.id+'-'+data.time,fields},currentDocument:{exists:false}}
  const latest={update:{name:root+'/latest/'+data.id,fields}}
  const commit=writes=>fetch(base+':commit',{
    method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',redirect:'error',body:JSON.stringify({writes}),
    signal:AbortSignal.timeout(20000)
  })
  // History and its public projection change together. A delayed offline
  // reading may only backfill history, never overwrite a newer capture.
  const result=await commit([log,latest])
  if(result.ok||result.status===409)return
  if(result.status===403||result.status===400){
    const current=await fetch(base+'/latest/'+data.id,{cache:'no-store',signal:AbortSignal.timeout(10000)})
    if(current.ok && Number((await current.json()).fields.time.integerValue)>=data.time){
      const backfill=await commit([log])
      if(backfill.ok||backfill.status===409)return
    }
  }
  throw Error('Reading upload failed')
}

// Keep recent history plus every reading still waiting for delivery.
export function retained(rows){
  return rows.filter((row,i)=>i<500||row.state!=='Synced')
}

export function restoreRecords(raw){
  const rows=[]
  let saved
  try{saved=JSON.parse(raw)}catch{return rows}
  if(!Array.isArray(saved))return rows
  for(const row of saved){
    try{
      rows.push({...payload(row),state:row.state==='Synced'?'Synced':'Sync failed'})
    }catch{} // Skip a damaged entry without losing the rest of the queue.
  }
  return retained(rows)
}

// Round-robin prevents a rejected reading from blocking every later retry.
export function retryQueue(){
  let cursor
  return async function drain(rows,upload){
    const pending=rows.filter(row=>row.state==='Sync failed').reverse()
    const start=pending.indexOf(cursor)
    const batch=start>0?pending.slice(start).concat(pending.slice(0,start)):pending
    for(const row of batch.slice(0,10)){
      if(row.state==='Sync failed')await upload(row)
    }
    cursor=batch[10]
  }
}

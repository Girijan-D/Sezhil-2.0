import {database,authorize} from './operator.mjs'
import {decode} from '../profiles.mjs'
const root=database.split('/v1/')[1]
async function latest(id){
  const r=await fetch(database+'/latest/'+id,{cache:'no-store'})
  if(r.status===404)return null
  if(!r.ok)throw Error('Could not load the dashboard reading.')
  return r.json()
}
// A reassignment can expose an older reading that belongs under the old ID.
// Query only that ID, including earlier corrections whose document names differ.
async function previous(id,excluded,Authorization){
  let best,cursor
  do{
    const structuredQuery={from:[{collectionId:'scans'}],limit:250,
      where:{fieldFilter:{field:{fieldPath:'id'},op:'EQUAL',value:{stringValue:id}}},
      orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}]}
    if(cursor)structuredQuery.startAt={values:[{referenceValue:cursor}],before:false}
    const r=await fetch(database+':runQuery',{method:'POST',headers:{Authorization,'Content-Type':'application/json'},body:JSON.stringify({structuredQuery})})
    if(!r.ok)throw Error('Could not restore the preceding reading.')
    const docs=(await r.json()).map(item=>item.document).filter(Boolean)
    for(const d of docs)if(d.name!==excluded&&(!best||decode(d).time>decode(best).time))best=d
    cursor=docs.length===250?docs.at(-1).name:null
  }while(cursor)
  return best
}
function snapshot(id,fields,current){
  const name=root+'/latest/'+id
  const currentDocument=current?{updateTime:current.updateTime}:{exists:false}
  if(!fields)return {delete:name,currentDocument}
  const clean={...fields}
  delete clean.verifiedLeaves
  return {update:{name,fields:clean},currentDocument}
}
function matches(doc,reading){
  if(!doc)return false
  const current=decode(doc)
  return current.time===reading.time && (current.origin||current.id)===(reading.origin||reading.id)
}
async function selected(row,Authorization){
  const path=(row.origin||row.id)+'-'+row.time
  if(row.key&&row.key!==path)throw Error('Refresh the selected reading.')
  const response=await fetch(database+'/scans/'+path,{headers:{Authorization},cache:'no-store'})
  if(!response.ok)throw Error('Reading unavailable. Refresh the page.')
  const doc=await response.json(),data=decode(doc)
  if(!matches(doc,row)||row.id!==data.id||row.assignment!==data.assignment||row.leaves!==data.leaves)
    throw Error('This reading changed. Check the latest version.')
  return doc
}
async function commit(writes,Authorization){
  const r=await fetch(database+':commit',{method:'POST',headers:{Authorization,'Content-Type':'application/json'},
    body:JSON.stringify({writes}),signal:AbortSignal.timeout(20000)})
  if(!r.ok)throw Error('Could not save. Refresh the readings and try again.')
}
async function restore(old,data,doc,Authorization,writes){
  if(!matches(old,data))return
  const prior=await previous(data.id,doc.name,Authorization)
  writes.push(snapshot(data.id,prior?.fields,old))
}
export async function removeRecord(row,password){
  // Reauthenticate at the point of deletion, never reuse a view session.
  const auth=await authorize(password)
  const doc=await selected(row,auth)
  const writes=[{delete:doc.name,currentDocument:{updateTime:doc.updateTime}}]
  await restore(await latest(row.id),row,doc,auth,writes)
  await commit(writes,auth)
}
export async function assign(row,id,password,leaves=row.leaves,rename=null){
  const auth=await authorize(password)
  const doc=await selected(row,auth)
  const fields={...doc.fields,id:{stringValue:id},origin:{stringValue:row.origin||row.id},assignment:{stringValue:'confirmed'}}
  if(leaves!==row.leaves){
    fields.leaves={integerValue:String(leaves)}
    fields.verifiedLeaves={booleanValue:true}
  }
  const writes=[{update:{name:doc.name,fields},currentDocument:{updateTime:doc.updateTime}}]
  if(rename){
    const response=await fetch(database+'/profiles/'+id,{cache:'no-store'})
    if(!response.ok&&response.status!==404)throw Error('Could not check the plant name.')
    const current=response.ok?await response.json():null
    if((current?decode(current).name:'')!==rename.before)throw Error('Name changed. Check the new value.')
    writes.push({
      update:{name:root+'/profiles/'+id,fields:{code:current?.fields.code||{stringValue:id},name:{stringValue:rename.name}}},
      currentDocument:current?{updateTime:current.updateTime}:{exists:false}
    })
  }
  const old=await latest(row.id)
  const target=id===row.id?old:await latest(id)
  if(target&&decode(target).time===row.time&&!matches(target,row))
    throw Error('This plant already has a reading at that time.')
  if(id!==row.id)await restore(old,row,doc,auth,writes)
  if(!target||decode(target).time<=row.time)writes.push(snapshot(id,fields,target))
  await commit(writes,auth)
}

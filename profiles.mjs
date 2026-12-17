const farmRoot='https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents/'
export const decode=doc=>Object.fromEntries(Object.entries(doc.fields||{}).map(([key,v])=>[key,v.stringValue??v.booleanValue??Number(v.integerValue)]))
export async function allDocs(group){
  const docs=[]
  let page=''
  do{
    const response=await fetch(farmRoot+group+'?pageSize=300&pageToken='+encodeURIComponent(page),{cache:'no-store',signal:AbortSignal.timeout(15000)})
    if(!response.ok)throw Error('Cannot load '+group+'. Check connectivity.')
    const data=await response.json()
    docs.push(...(data.documents||[]))
    page=data.nextPageToken
  }while(page)
  return docs
}
export const keyOf=doc=>doc.name.split('/').pop()
export async function directory(){
  const docs=await allDocs('profiles')
  return new Map(docs.map(doc=>[keyOf(doc),{...decode(doc),updated:doc.updateTime}]))
}
export function resolveId(map,value){
  for(const [key,p] of map)if(p.code===value)return key
  return value
}
export function label(map,key){
  const p=map.get(key)
  return p?.name?p.name+' · '+p.code:p?.code||key
}

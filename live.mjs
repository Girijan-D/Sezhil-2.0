// Listeners use in-memory Firestore. Durable writes go through sync.mjs.
let pending
export function live(){
  if(!pending) pending=Promise.all([
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js')
  ]).then(([app,f])=>{
    const db=f.initializeFirestore(app.initializeApp({projectId:'sezhil-fefd0'},'sezhil-live'),
      {localCache:f.memoryLocalCache()})
    return {f,db}
  }).catch(e=>{pending=null;throw e})
  return pending
}

export function observe(path,receive,fail,cached){
  let closed=false,stop
  live().then(({f,db})=>{
    if(!closed)stop=f.onSnapshot(f.collection(db,path),{includeMetadataChanges:true},snap=>{
      if(snap.metadata.fromCache)cached?.()
      else receive(snap.docs.map(d=>({...d.data(),key:d.id})))
    },fail)
  }).catch(fail)
  return ()=>{closed=true;stop?.()}
}

export const database='https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents'
export async function authorize(password){
  const config=await fetch('../firebase-web.json',{cache:'no-store'})
  if(!config.ok)throw Error('Could not load sign-in settings.')
  const {apiKey}=await config.json()
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(apiKey),{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:'operator@sezhil-fefd0.firebaseapp.com',password:'Sezhil2!'+password,returnSecureToken:true}),
    signal:AbortSignal.timeout(15000)
  })
  if(!response.ok)throw Error(response.status===429?'Too many attempts. Try later.':'Sign-in failed. Check the password and try again.')
  return 'Bearer '+(await response.json()).idToken
}
export async function command(id,plant,password){
  const Authorization=await authorize(password)
  const path=database+'/commands/'+id
  const current=await fetch(path,{cache:'no-store'})
  if(!current.ok&&current.status!==404)throw Error('Camera requests are unavailable.')
  const previous=current.ok?await current.json():null
  if(previous && Date.now()-Date.parse(previous.updateTime)<90000){
    const station=await fetch(database+'/stations/'+id,{cache:'no-store'}).then(r=>r.json())
    if(station.fields?.ack?.stringValue!==previous.fields.nonce.stringValue || station.fields?.result?.stringValue==='capturing')
      throw Error('This Pi already has a request. Wait for it to finish.')
  }
  const guard=previous?'updateTime='+encodeURIComponent(previous.updateTime):'exists=false'
  const nonce=crypto.randomUUID().replaceAll('-','')
  const response=await fetch(path+'?currentDocument.'+guard,{
    method:'PATCH',headers:{Authorization,'Content-Type':'application/json'},
    body:JSON.stringify({fields:{plant:{stringValue:plant},nonce:{stringValue:nonce}}}),
    signal:AbortSignal.timeout(15000)
  })
  if(!response.ok)throw Error('Request was not accepted. Refresh the camera status and retry.')
  return nonce
}

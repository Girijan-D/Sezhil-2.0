import {live} from './live.mjs'
// The Pi keeps one compressed preview until the next one is ready. The
// capture schedule and the ID assignment timer do not expire preview data.
export function frameStore(onChange){
  let current=null
  function clear(){
    current?.bytes.fill(0)
    current=null
  }
  function put(frame){
    if(current&&frame.time<=current.time){
      if(frame!==current)frame.bytes.fill(0)
      return
    }
    clear()
    current=frame
    onChange(current)
  }
  return {get:()=>current,put,clear}
}

// Firestore exchanges short-lived connection descriptions only. No camera bytes
// enter the signaling API. Encrypt network candidates for the receiving peer.
const rtc=()=>new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]})
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
async function keys(){
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveKey'])
  const pub=encode(await crypto.subtle.exportKey('raw',pair.publicKey))
  async function shared(value){
    const publicKey=await crypto.subtle.importKey('raw',decode(value),{name:'ECDH',namedCurve:'P-256'},false,[])
    return crypto.subtle.deriveKey({name:'ECDH',public:publicKey},pair.privateKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  }
  return {pub,shared}
}
async function seal(key,value){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=new TextEncoder().encode(value)
  return encode(iv)+encode(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes))
}
async function open(key,s){
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(s.slice(0,16))},key,decode(s.slice(16)))
  return new TextDecoder().decode(bytes)
}
async function local(pc){
  await pc.setLocalDescription()
  if(pc.iceGatheringState!=='complete')await new Promise(done=>{
    const timeout=setTimeout(done,3500)
    pc.onicegatheringstatechange=()=>{
      if(pc.iceGatheringState==='complete'){clearTimeout(timeout);done()}
    }
  })
  return pc.localDescription.sdp
}
function transmit(channel,frame){
  if(!frame||channel.readyState!=='open')return
  const {time,bytes,targets}=frame
  channel.send(JSON.stringify({time,targets,size:bytes.length}))
  for(let i=0;i<bytes.length;i+=16384)channel.send(bytes.subarray(i,i+16384))
}
export function publisher(){
  const peers=new Map()
  const store=frameStore(frame=>{
    for(const {channel} of peers.values())if(channel)try{transmit(channel,frame)}catch{channel.close()}
  })
  let version=0
  function release(){version++;store.clear()}
  async function capture(photo,time,plants){
    const seq=++version
    const canvas=document.createElement('canvas')
    canvas.width=Math.min(960,photo.width)
    canvas.height=Math.round(photo.height*canvas.width/photo.width)
    canvas.getContext('2d').drawImage(photo,0,0,canvas.width,canvas.height)
    let blob
    try{blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.74))}
    finally{canvas.width=canvas.height=0}
    if(!blob||seq!==version)return
    const bytes=new Uint8Array(await blob.arrayBuffer())
    if(seq!==version){bytes.fill(0);return}
    store.put({bytes,time,targets:plants.map(p=>p.id)})
  }
  async function serve(id){
    const {f,db}=await live(),pair=await keys()
    const base='signals/'+id
    await f.setDoc(f.doc(db,base),{pub:pair.pub})
    const offers=f.collection(db,base+'/offers')
    const cleanup=ref=>f.deleteDoc(ref).catch(()=>{})
    const stop=f.onSnapshot(offers,snap=>{
      for(const change of snap.docChanges()){
        if(change.type!=='added')continue
        const offer=change.doc,request=offer.data()
        if(request.to!==pair.pub||Date.now()-request.time>45000){cleanup(offer.ref);continue}
        if(peers.size>=8||peers.has(offer.id))continue
        const pc=rtc(),item={pc}
        peers.set(offer.id,item)
        const answer=f.doc(db,base+'/answers/'+offer.id)
        const end=()=>{peers.delete(offer.id);pc.close()}
        const limit=setTimeout(()=>{cleanup(offer.ref);cleanup(answer);if(pc.connectionState!=='connected')end()},45000)
        pc.onconnectionstatechange=()=>{if(['failed','closed','disconnected'].includes(pc.connectionState))end()}
        pc.ondatachannel=({channel})=>{
          item.channel=channel
          channel.onclose=end
          channel.onopen=()=>{transmit(channel,store.get());cleanup(offer.ref);cleanup(answer);clearTimeout(limit)}
        }
        ;(async()=>{
          const key=await pair.shared(request.pub)
          await pc.setRemoteDescription({type:'offer',sdp:await open(key,request.body)})
          const body=await seal(key,await local(pc))
          await f.setDoc(answer,{body,time:Date.now()})
        })().catch(end)
      }
    },err=>console.warn('Preview signaling unavailable',err.code))
    window.addEventListener('pagehide',()=>{release();stop();for(const p of peers.values())p.pc.close()},{once:true})
  }
  return {serve,capture,release}
}

export function watch(id,display,state){
  let closed=false,pc,cancel=()=>{},retry,partial,deadline,partialTimer
  function reset(){
    clearTimeout(partialTimer)
    partial?.bytes.fill(0)
    partial=null
  }
  function receive(event){
    if(typeof event.data==='string'){
      // Older stations can signal clear on shutdown or before a transfer.
      // Keep the last visible frame until the replacement has decoded.
      reset()
      if(event.data==='clear')return
      const {time,size,targets}=JSON.parse(event.data)
      if(!Number.isSafeInteger(size)||size<1||size>1500000||!Number.isSafeInteger(time)||!Array.isArray(targets)||time<=0||time>Date.now()+30000)return
      partial={time,targets,bytes:new Uint8Array(size),offset:0}
      partialTimer=setTimeout(reset,15000)
    }else if(partial){
      const chunk=new Uint8Array(event.data)
      try{partial.bytes.set(chunk,partial.offset);partial.offset+=chunk.length}
      finally{chunk.fill(0)}
      if(partial.offset===partial.bytes.length){
        const frame=partial;partial=null;reset()
        // The dashboard copies the JPEG into a decoder synchronously.
        // Once handed off, keep only the displayed canvas pixels.
        try{display(frame)}finally{frame.bytes.fill(0)}
      }
    }
  }
  function disconnect(){
    clearTimeout(deadline);clearTimeout(retry);reset();cancel()
    if(pc){pc.onconnectionstatechange=null;pc.close();pc=null}
  }
  function reconnect(){
    disconnect()
    if(closed)return
    state(false)
    retry=setTimeout(connect,25000)
  }
  async function connect(){
    if(closed)return
    try{
      const {f,db}=await live(),base='signals/'+id
      const station=await f.getDocFromServer(f.doc(db,base))
      if(closed)return
      if(!station.exists()){retry=setTimeout(connect,5000);return}
      const to=station.data().pub,pair=await keys(),key=await pair.shared(to)
      if(closed)return
      const peer=pc=rtc(),channel=pc.createDataChannel('preview')
      channel.binaryType='arraybuffer'
      channel.onmessage=e=>{if(peer===pc)try{receive(e)}catch{reset()}}
      channel.onopen=()=>{clearTimeout(deadline);state(true);cancel()}
      channel.onclose=()=>{if(peer===pc)reconnect()}
      const body=await seal(key,await local(pc))
      if(closed||peer!==pc)return
      const token=crypto.randomUUID().replaceAll('-','')
      const request=f.doc(db,base+'/offers/'+token),answer=f.doc(db,base+'/answers/'+token)
      const stop=f.onSnapshot(answer,async doc=>{
        if(!doc.exists()||pc!==peer||peer.remoteDescription)return
        try{await peer.setRemoteDescription({type:'answer',sdp:await open(key,doc.data().body)})}
        catch{if(pc===peer)reconnect()}
      },reconnect)
      cancel=()=>{stop();f.deleteDoc(request).catch(()=>{});f.deleteDoc(answer).catch(()=>{});cancel=()=>{}}
      deadline=setTimeout(reconnect,30000)
      await f.setDoc(request,{pub:pair.pub,to,body,time:Date.now()})
    }catch{reconnect()}
  }
  connect()
  return ()=>{closed=true;disconnect()}
}

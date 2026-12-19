import {openHistory,authorize,database} from './operator.mjs'
import {$,table,notify,protect} from './table.mjs?rev=3b7975a'
import {decode} from '../profiles.mjs'

const render=table(true),clear=document.createElement('button')
clear.type='button'
clear.className='danger'
clear.textContent='Remove all data'
clear.hidden=true
$('download').after(clear)
let readings=[]
function show(rows){
  readings=rows
  clear.hidden=$('lock').hidden
  clear.disabled=!rows.length
  render(rows)
}

async function removeAll(rows,password){
  const Authorization=await authorize(password)
  async function post(method,body){
    const response=await fetch(database+':'+method,{
      method:'POST',headers:{Authorization,'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(30000)
    })
    if(!response.ok)throw Error('Request failed')
    return response.json()
  }
  async function list(collectionId){
    const result=await post('runQuery',{structuredQuery:{
      from:[{collectionId}],select:{fields:['id','origin','time'].map(fieldPath=>({fieldPath}))}
    }})
    return result.map(item=>item.document).filter(Boolean)
  }
  const targets=new Set(rows.map(row=>row.key))
  const [scans,latest]=await Promise.all([list('scans'),list('latest')])
  const current=new Map()
  for(const doc of latest){
    const r=decode(doc)
    current.set((r.origin||r.id)+'-'+r.time,doc)
  }
  // Keep each dashboard entry in the same commit as its scan. A newer
  // capture or edit invalidates the updateTime guard instead of being erased.
  let writes=[],count=0
  async function flush(){
    if(!writes.length)return
    await post('commit',{writes})
    writes=[]
  }
  for(const doc of scans){
    const key=doc.name.split('/').pop()
    if(!targets.has(key))continue
    const pair=[doc,current.get(key)].filter(Boolean)
    if(writes.length+pair.length>400)await flush()
    for(const item of pair)writes.push({delete:item.name,currentDocument:{updateTime:item.updateTime}})
    count++
  }
  await flush()
  return count
}
clear.onclick=()=>{
  const rows=readings.slice()
  if(!rows.length)return
  protect('Remove all plant readings?',
    'Permanently delete all '+rows.length+' saved readings, including those hidden by search, from Plants and the dashboard. This cannot be undone. Plant names, Pi settings and the camera preview will stay.',
    'Delete',async password=>{
      clear.disabled=true
      try{
        const count=await removeAll(rows,password)
        $('search').value=''
        $('search').dispatchEvent(new Event('input'))
        notify('Readings removed: '+count+'.')
      }catch(error){
        if(error.message.includes('Sign-in failed')||error.message.includes('Too many attempts'))throw error
        throw Error('Deletion interrupted. Some readings may remain. Check your connection and retry.')
      }finally{clear.disabled=!readings.length}
    })
}
let close,generation=0
function lock(){
  generation++
  close?.();close=null
  $('confirm').close()
  $('password').value=$('search').value=''
  $('lock').hidden=$('history-records').hidden=true
  $('gate').hidden=false
  show([])
  notify('')
}
$('lock').onclick=lock
window.addEventListener('pagehide',lock)
$('unlock').onsubmit=async event=>{
  event.preventDefault()
  const button=event.target.querySelector('button'),password=$('password').value
  const current=++generation
  $('password').value=''
  button.disabled=true
  notify('Connecting to history…')
  try{
    const stop=await openHistory(password,data=>{
      if(current!==generation)return
      $('gate').hidden=true
      $('lock').hidden=$('history-records').hidden=false
      notify('')
      show(data)
    },()=>{lock();notify('History unavailable. Check your connection and unlock again.')})
    if(current===generation)close=stop
    else stop()
  }catch(err){notify(err.message)}
  finally{button.disabled=false}
}

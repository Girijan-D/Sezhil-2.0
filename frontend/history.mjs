import {openHistory} from './operator.mjs'
import {$,table,notify} from './table.mjs'

const show=table(true)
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

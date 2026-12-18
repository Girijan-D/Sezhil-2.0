import {observe,live} from '../live.mjs'
import {watch} from '../frames.mjs'
import {greenLayer} from '../scan.mjs'
import {command} from './operator.mjs'
import {$,fmt,protect,notify} from './table.mjs'
const canvases=[$('original'),$('mask')]
let station,stations=[],stop,stopCloud,connected=false,frameTime=0,version=0,request,choose
const active=s=>s&&navigator.onLine&&Date.now()-s.seen<125000
function clear(){
  version++;frameTime=0
  for(const c of canvases){c.hidden=true;c.width=c.height=0}
}
async function display(frame){
  if(!frame||frame.time<=frameTime)return
  const seq=version,bitmap=await createImageBitmap(new Blob([frame.bytes],{type:'image/jpeg'}))
  try{
    // A new heartbeat, a failed decode or a partial transfer must leave
    // both views intact. Resizing clears each old canvas before drawing.
    if(seq!==version||frame.time<=frameTime)return
    for(const c of canvases){
      c.width=bitmap.width;c.height=bitmap.height
      const ctx=c.getContext('2d')
      ctx.drawImage(bitmap,0,0)
      if(c.id==='mask'){
        const data=ctx.getImageData(0,0,c.width,c.height)
        greenLayer(data.data);ctx.putImageData(data,0,0);data.data.fill(0)
      }
      c.hidden=false
    }
    frameTime=frame.time
    if(!window.getApiBase()){
      $('node1-preview').hidden=true
    }
    tick()
  }finally{bitmap

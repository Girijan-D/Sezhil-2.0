export const conditions = [
  ['Bacterial spot','Check for small dark, water-soaked spots on leaves and fruit.'],
  ['Early blight','Look for concentric rings on older, lower leaves.'],
  ['Late blight','Check promptly for expanding wet-looking patches and white growth below leaves.'],
  ['Leaf mold','Inspect the underside of yellow patches for olive-colored growth.'],
  ['Septoria leaf spot','Look for many pale circular spots with dark rims and tiny black dots.'],
  ['Two-spotted spider mites','Check leaf undersides for fine webbing and moving mites with a hand lens.'],
  ['Target spot','Check for brown lesions with darker rings. Compare with early blight.'],
  ['Yellow leaf curl virus','Check for yellow margins, upward curling, stunting and whiteflies.'],
  ['Mosaic virus','Check for irregular light and dark green mottling and distorted shoots.'],
  ['Healthy appearance','No supported symptom was recognized on the sampled foliage. Inspect the rest of the plant.']
]
export const validId = id => /^B\d{1,5}V\d{1,5}P\d{1,5}$/.test(id)
export const interval = 300000

// Class 10 contains other crops. Require corroboration for wide views.
export function decide(votes) {
  const good = votes.filter(v=>v.index!==10 && v.score>=.90)
  if (!good.length || good.length < Math.ceil(votes.length*.6)) return null
  const tally = new Map()
  for (const v of good) tally.set(v.index,(tally.get(v.index)||0)+1)
  const [key,n] = [...tally].sort((a,b)=>b[1]-a[1])[0]
  const index = n > good.length/2 ? key : -1
  const group = index===-1 ? good : good.filter(v=>v.index===index)
  return {condition:index,confidence:Math.round(100*group.reduce((s,v)=>s+v.score,0)/group.length)}
}

// Eight-connected color components with a bounded work queue. Counts are visible regions.
export function measure(data,w,h) {
  const size=w*h, mask=new Uint8Array(size), queue=new Int32Array(size)
  let green=0,yellow=0,brown=0,edges=0
  for(let i=0;i<size;i++){
    const r=data[4*i], g=data[4*i+1], b=data[4*i+2]
    if(i%w && Math.abs(g-data[4*i-3])>18)edges++
    if(g>45 && g>r*1.06 && g>b*1.2) {green++;mask[i]=1}
    else if(r>105 && r>1.55*g && r>1.65*b) mask[i]=2
    else if(r>95 && g>80 && r>=g*.94 && r<g*1.42 && g>b*1.7) {yellow++;mask[i]=3}
    else if(r>60 && r<180 && r>g*1.2 && g>b*1.3)brown++
  }
  const counts={leaves:0,tomatoes:0,flowers:0,buds:0,fruits:0}
  for(let i=0;i<size;i++){
    const kind=mask[i]
    if(!kind)continue
    let start=0,end=1,left=w,top=h,right=0,bottom=0
    mask[i]=0;queue[0]=i
    while(start<end){
      const p=queue[start++],x=p%w,y=Math.floor(p/w)
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
      for(let a=Math.max(0,y-1);a<=Math.min(h-1,y+1);a++)
        for(let c=Math.max(0,x-1);c<=Math.min(w-1,x+1);c++){
          const j=a*w+c
          if(mask[j]===kind){mask[j]=0;queue[end++]=j}
        }
    }
    const dx=right-left+1,dy=bottom-top+1,area=end/size,fill=end/(dx*dy)
    const round=Math.min(dx,dy)/Math.max(dx,dy)>.77 && fill>.62 && fill<.91
    if(kind===2 && round && area>.0008) {counts.tomatoes++;counts.fruits++}
    if(kind===3 && area>.00014 && area<.008 && fill>.2)counts.flowers++
    if(kind===1){
      if(round && area>.002 && area<.13)counts.fruits++
      else if(round && area>.00012 && area<.00065)counts.buds++
      else if(area>.00065)counts.leaves++
    }
  }
  const greenPct=Math.round(100*green/Math.max(1,green+yellow+brown))
  const stage=counts.tomatoes?'Ripening':counts.fruits?'Fruiting':counts.flowers?'Flowering':counts.buds?'Budding':'Vegetative'
  const foliage=green/size>.035 || (green/size>.015 && (yellow+brown)/size>.12)
  return {...counts,greenPct,stage,usable:foliage && edges/size>.008}
}

let classifier
async function load(){
  const {ImageClassifier,FilesetResolver}=await import('./vision_bundle.mjs')
  const assets=await FilesetResolver.forVisionTasks(new URL('.',location.href).href.slice(0,-1))
  return ImageClassifier.createFromOptions(assets,{
    baseOptions:{modelAssetPath:new URL('leaf.tflite',location.href).href,delegate:'CPU'},
    runningMode:'IMAGE',maxResults:2
  })
}
// Find sparse foliage on a thumbnail, then resample from original pixels once.
function foliageBounds(data,w,h){
  let left=w,right=0,top=h,bottom=0,total=0
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=(y*w+x)*4
    const green=j=>data[j+1]>45 && data[j+1]>data[j]*1.08 && data[j+1]>data[j+2]*1.2
    if(!green(i)||!green(i+4)||!green(i+w*4))continue
    total++
    left=Math.min(left,x);right=Math.max(right,x)
    top=Math.min(top,y);bottom=Math.max(bottom,y)
  }
  if(total<40 || total>w*h*.12)return null
  const pad=Math.max(8,Math.ceil(Math.max(right-left,bottom-top)*.25))
  left=Math.max(0,left-pad);top=Math.max(0,top-pad)
  const width=Math.min(w,right+pad)-left,height=Math.min(h,bottom+pad)-top
  return width*height<w*h*.55?[left/w,top/h,width/w,height/h]:null
}
export async function analyze(image,box,notify,focus=true){
  const [x,y,w,h]=box
  const W=image.width*w,H=image.height*h
  if(Math.min(W,H)<128)throw Error('Plant too small. Move the camera closer.')
  const canvas=document.createElement('canvas'),scale=Math.min(1,640/Math.max(W,H))
  canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(image,x*image.width,y*image.height,W,H,0,0,canvas.width,canvas.height)
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
  const bounds=focus && foliageBounds(pixels,canvas.width,canvas.height)
  if(bounds){
    const [a,b,c,d]=bounds
    if(Math.min(W*c,H*d)>=128){
      notify('Isolating foliage…')
      return analyze(image,[x+a*w,y+b*h,c*w,d*h],notify,false)
    }
  }
  const {usable,...metrics}=measure(pixels,canvas.width,canvas.height)
  if(!usable)throw Error('Too little clear foliage. Try a brighter, closer photo.')
  notify('Loading local classifier…')
  classifier ??= await load()
  const tiles=[[0,0,1,1]]
  // Preserve the outline of a single leaf, then inspect its central tissue.
  tiles.push([.12,.12,.76,.76])
  if(Math.min(W,H)>=400)for(const a of [0,.4])for(const b of [0,.4])tiles.push([a,b,.6,.6])
  canvas.width=canvas.height=160
  const votes=[]
  for(const [a,b,c,d] of tiles){
    ctx.drawImage(image,x*image.width+a*W,y*image.height+b*H,c*W,d*H,0,0,160,160)
    if(!measure(ctx.getImageData(0,0,160,160).data,160,160).usable)continue
    notify('Checking leaf region '+(votes.length+1)+'…')
    await new Promise(resolve=>setTimeout(resolve,0))
    const [top,second]=classifier.classify(canvas).classifications[0].categories
    if(second && top.score-second.score<.2)continue
    if(top?.index===10 && top.score>=.90)throw Error('Possible other crop. Frame just one tomato plant.')
    if(top)votes.push(top)
  }
  if(!votes.length)throw Error('No clear leaf. Frame one tomato leaf in even light.')
  const vote=decide(votes)
  if(vote && (votes.length<2 || votes.filter(v=>v.index===vote.condition && v.score>=.9).length<Math.ceil(votes.length*.67))){
    vote.condition=-1
  }
  if(!vote)throw Error('Tomato not confirmed. Isolate a tomato leaf and scan again.')
  const health=vote.condition<0?null:Math.round(metrics.greenPct*(vote.condition===9?1:.65))
  return {...metrics,...vote,health,regions:votes.length}
}

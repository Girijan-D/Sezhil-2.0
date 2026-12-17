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
    if(isGreen(r,g,b)) {green++;mask[i]=1}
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
// Excess green resists changes in exposure. Neutral screen backgrounds and
// bright reflections must pass both the relative and absolute colour tests.
export function isGreen(r,g,b){
  return g>32 && g-r>Math.max(5,g*.045) && g-b>Math.max(8,g*.09) && 2*g-r-b>24
}
export function greenLayer(pixels){
  for(let i=0;i<pixels.length;i+=4){
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2]
    const l=(r+2*g+b)/4
    if(isGreen(r,g,b)){
      pixels[i]=r*.4;pixels[i+1]=g*.6+100;pixels[i+2]=b*.45+30
    }else{
      pixels[i]=l*.29;pixels[i+1]=l*.32;pixels[i+2]=l*.31
    }
  }
}

// Group adjacent occupied cells. A remote green speck must not expand the
// bounding box of the main subject to the whole frame.
export function regions(data,w,h){
  const step=6,cols=Math.ceil(w/step),rows=Math.ceil(h/step)
  const grid=new Uint8Array(cols*rows),groups=[]
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4
    if(isGreen(data[i],data[i+1],data[i+2]))grid[Math.floor(y/step)*cols+Math.floor(x/step)]++
  }
  for(let i=0;i<grid.length;i++){
    if(grid[i]<4)continue
    const q=[i]
    let count=grid[i],l=cols,r=0,t=rows,b=0
    grid[i]=0
    for(let k=0;k<q.length;k++){
      const cell=q[k],x=cell%cols,y=Math.floor(cell/cols)
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
      for(let a=Math.max(0,y-2);a<=Math.min(rows-1,y+2);a++)
        for(let c=Math.max(0,x-2);c<=Math.min(cols-1,x+2);c++){
          const j=a*cols+c
          if(grid[j]>=4){count+=grid[j];grid[j]=0;q.push(j)}
        }
    }
    if(count<24||q.length<2)continue
    const dx=(r+1-l)*step,dy=(b+1-t)*step
    if(Math.max(dx,dy)>Math.min(dx,dy)*8)continue
    const pad=Math.max(5,Math.max(dx,dy)*.18)
    const x=Math.max(0,l*step-pad),y=Math.max(0,t*step-pad)
    groups.push({count,box:[x/w,y/h,(Math.min(w,(r+1)*step+pad)-x)/w,(Math.min(h,(b+1)*step+pad)-y)/h]})
  }
  return groups.sort((a,b)=>b.count-a.count).slice(0,3).map(g=>g.box)
}
function reject(reason){
  throw Object.assign(Error(reason+'. Frame a well-lit tomato leaf and retry.'),{reason})
}
export async function analyze(image,box,notify){
  const [x,y,w,h]=box,W=image.width*w,H=image.height*h
  if(Math.min(W,H)<32)reject('Insufficient detail')
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  // Each view samples the full-resolution camera pixels, never an upscaled thumbnail.
  function sample([a,b,c,d],size){
    const scale=size/Math.max(W*c,H*d)
    canvas.width=size===160?160:Math.max(1,Math.round(W*c*scale))
    canvas.height=size===160?160:Math.max(1,Math.round(H*d*scale))
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(image,x*image.width+a*W,y*image.height+b*H,c*W,d*H,0,0,canvas.width,canvas.height)
    return ctx.getImageData(0,0,canvas.width,canvas.height).data
  }
  try{
    notify('Locating foliage…')
    const pixels=sample([0,0,1,1],Math.min(896,Math.max(W,H)))
    const candidates=regions(pixels,canvas.width,canvas.height)
    if(!candidates.length)reject('No clear foliage')
    let usableRegion=false,uncertain
    for(const roi of candidates){
      const [a,b,c,d]=roi
      if(Math.min(W*c,H*d)<24)continue
      const view=sample(roi,Math.min(640,Math.max(W*c,H*d)))
      const {usable,...metrics}=measure(view,canvas.width,canvas.height)
      if(!usable)continue
      usableRegion=true
      notify('Loading local classifier…')
      classifier ??= await load()
      // Keep outline votes separate from partial tissue. A corner tile
      // may contain soil or a different species even after focusing.
      const tiles=[[0,0,1,1],[.04,.04,.92,.92],[.08,.08,.84,.84],[.13,.13,.74,.74],[.18,.18,.64,.64]]
      if(Math.min(W*c,H*d)>180)for(const u of [0,.42])for(const v of [0,.42])tiles.push([u,v,.58,.58])
      const votes=[],central=[]
      for(const [i,[u,v,p,q]] of tiles.entries()){
        if(i===5&&central.length>=3&&central.filter(v=>v.score>=.9&&v.index===central[0].index).length>=3)break
        const tile=sample([a+c*u,b+d*v,c*p,d*q],160)
        if(!measure(tile,160,160).usable)continue
        notify('Checking leaf region '+(votes.length+1)+'…')
        await new Promise(resolve=>setTimeout(resolve,0))
        const [top,second]=classifier.classify(canvas).classifications[0].categories
        if(top&&(!second||top.score-second.score>=.2)){
          votes.push(top)
          if(i<5)central.push(top)
        }
      }
      const core=central.filter(v=>v.index!==10&&v.score>=.7)
      if(core.length<2||core.length*2<=central.length)continue
      const vote=decide(central)
      const agreeing=vote?central.filter(v=>v.index===vote.condition&&v.score>=.9):[]
      const tissue=votes.slice(central.length).filter(v=>v.score>=.9&&v.index!==10)
      if(!vote||agreeing.length<Math.max(2,Math.ceil(central.length*2/3))||
        (tissue.length>=2&&tissue.every(v=>v.index!==vote.condition))){
        uncertain={...metrics,condition:-1,confidence:0,health:null,regions:votes.length,reason:'Mixed symptoms'}
        continue
      }
      const health=Math.round(metrics.greenPct*(vote.condition===9?1:.65))
      return {...metrics,...vote,health,regions:votes.length}
    }
    if(uncertain)return uncertain
    reject(usableRegion?'Tomato not confirmed':'Insufficient detail')
  }finally{canvas.width=canvas.height=0}
}

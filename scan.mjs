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
  let green=0,yellow=0,brown=0,edges=0,outline=0
  for(let i=0;i<size;i++){
    const r=data[4*i], g=data[4*i+1], b=data[4*i+2]
    if(i%w && Math.abs(g-data[4*i-3])>18)edges++
    if(isGreen(r,g,b)) {
      green++;mask[i]=1
      if((i%w&&mask[i-1]!==1)||(i>=w&&mask[i-w]!==1))outline++
    }
    else if(r>94 && r>1.44*g && r>1.7*b) mask[i]=2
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
    const fruitShape=Math.min(dx,dy)/Math.max(dx,dy)>.64 && fill>.54 && fill<.93
    if(kind===2 && fruitShape && end>=24 && area>.00012) {counts.tomatoes++;counts.fruits++}
    if(kind===3 && area>.00014 && area<.0025 && fill>.3 && Math.min(dx,dy)/Math.max(dx,dy)>.42 && end>=20)counts.flowers++
    if(kind===1){
      if(round && area>.002 && area<.13 && Math.min(dx,dy)/Math.max(dx,dy)>.87)counts.fruits++
      else if(round && area>.00012 && area<.00042 && end>=24)counts.buds++
      else if(end>=14 && area>.00018 && fill>.12)counts.leaves++
    }
  }
  const greenPct=Math.round(100*green/Math.max(1,green+yellow+brown))
  // A sparse, small whole plant may be one connected silhouette.
  // Use its uncropped footprint as well as the focused leaflet count.
  const sparse=green/size<.18 && green>=16 && counts.leaves>=1 && counts.leaves<=6
  const stage=counts.tomatoes?'Ripening':counts.fruits?'Fruiting':counts.flowers>=2?'Flowering':counts.buds>=2?'Budding':sparse?'Sapling':'Vegetative'
  const foliage=green/size>.035 || (green/size>.015 && (yellow+brown)/size>.12)
  const usable=foliage && edges/size>.008
  // Sparse or soft-edged foliage can support counts without a diagnosis.
  const visible=green>=16 && (counts.leaves+counts.buds+counts.fruits-counts.tomatoes)>0 &&
    green/size>.005 && Math.max(outline,edges)>=Math.max(4,size*.00045)
  return {...counts,greenPct,stage,usable,visible}
}

let classifier
async function load(){
  const {ImageClassifier,FilesetResolver}=await import('./vision_bundle.mjs')
  const assets=await FilesetResolver.forVisionTasks(new URL('.',location.href).href.slice(0,-1))
  return ImageClassifier.createFromOptions(assets,{
    baseOptions:{modelAssetPath:new URL('leaf.tflite',location.href).href,delegate:'CPU'},
    runningMode:'IMAGE',maxResults:11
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
    if(count<12)continue
    const dx=(r+1-l)*step,dy=(b+1-t)*step
    if(Math.max(dx,dy)>Math.min(dx,dy)*8)continue
    const pad=Math.max(5,Math.max(dx,dy)*.18)
    const x=Math.max(0,l*step-pad),y=Math.max(0,t*step-pad)
    groups.push({count,box:[x/w,y/h,(Math.min(w,(r+1)*step+pad)-x)/w,(Math.min(h,(b+1)*step+pad)-y)/h]})
  }
  return groups.sort((a,b)=>b.count-a.count).slice(0,3).map(g=>g.box)
}
// Uncertain observations keep the visible measurements. The mean of the
// highest tomato-class scores is evidence only, never a disease diagnosis.
export function review(metrics,scores,reason){
  if(!metrics.tomatoes && scores.length && scores.every(v=>v.other>=.95))return null
  const confidence=scores.length?Math.round(100*scores.reduce((sum,v)=>sum+v.tomato,0)/scores.length):0
  return {...metrics,condition:-1,health:null,confidence,regions:scores.length,reason}
}
export function scanAdvice(r){
  if(conditions[r.condition])return conditions[r.condition][1]
  const reason=r.reason||r.diagnosis
  if(reason==='Analysis unavailable')return 'Visual estimates only. Reload the scanner to retry the leaf model.'
  if(r.tomatoes && !r.regions)return 'Possible ripe fruit. Verify counts and scan a leaf separately for disease.'
  if(r.stage==='Unknown')return 'No reliable measurements. Select a well-lit leaf or fruit and retry.'
  return 'Check the estimated counts and stage. Select one clear tomato leaf to assess disease.'
}
export function modelLabel(r){
  if(!r||!r.regions)return ''
  return r.confidence+(r.condition<0?'% top tomato class (mean)':'% model score')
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
    // Look outside the green crop as well. Ripe fruit often hangs below
    // the last leaves, and a fruit-only shot has no foliage crop at all.
    const scene=measure(pixels,canvas.width,canvas.height)
    let usableRegion=false,uncertain,modelFailed=false
    if(!candidates.length && scene.visible)candidates.push([0,0,1,1])
    for(const roi of candidates){
      const [a,b,c,d]=roi
      if(Math.min(W*c,H*d)<10)continue
      const view=sample(roi,Math.min(640,Math.max(W*c,H*d)))
      const {usable,visible,...metrics}=measure(view,canvas.width,canvas.height)
      if(!visible&&!usable)continue
      usableRegion=true
      if(metrics.stage==='Vegetative' && metrics.leaves<=6 &&
          (scene.stage==='Sapling'||(metrics.leaves>=1 && c*d<.12 || metrics.leaves>=2 && metrics.leaves<=4 && c*d<.65))){
        metrics.stage='Sapling'
      }
      if(scene.tomatoes>metrics.tomatoes){
        metrics.fruits+=scene.tomatoes-metrics.tomatoes
        metrics.tomatoes=scene.tomatoes
        metrics.stage='Ripening'
      }
      if(!classifier&&!modelFailed){
        notify('Loading local classifier…')
        try{classifier=await load()}catch{modelFailed=true}
      }
      // Keep outline votes separate from partial tissue. A corner tile
      // may contain soil or a different species even after focusing.
      const tiles=[[0,0,1,1],[.04,.04,.92,.92],[.08,.08,.84,.84],[.13,.13,.74,.74],[.18,.18,.64,.64]]
      if(Math.min(W*c,H*d)>180)for(const u of [0,.42])for(const v of [0,.42])tiles.push([u,v,.58,.58])
      const votes=[],central=[],scores=[]
      for(const [i,[u,v,p,q]] of tiles.entries()){
        if(modelFailed)break
        if(i===5&&central.length>=3&&central.filter(v=>v.score>=.9&&v.index===central[0].index).length>=3)break
        const tile=sample([a+c*u,b+d*v,c*p,d*q],160)
        const detail=measure(tile,160,160)
        if(!detail.usable&&!detail.visible)continue
        notify('Checking leaf region '+(votes.length+1)+'…')
        await new Promise(resolve=>setTimeout(resolve,0))
        let categories
        try{categories=classifier.classify(canvas).classifications[0].categories}
        catch{modelFailed=true;classifier=null;break}
        const [top,second]=categories
        if(!top)continue
        scores.push({tomato:categories.find(v=>v.index!==10)?.score??0,
          other:categories.find(v=>v.index===10)?.score??0})
        if(detail.usable&&(!second||top.score-second.score>=.2)){
          votes.push(top)
          if(i<5)central.push(top)
        }
      }
      const core=central.filter(v=>v.index!==10&&v.score>=.7)
      const supported=core.length>=2&&core.length*2>central.length
      const reason=modelFailed?'Analysis unavailable':supported?'Mixed symptoms':'Tomato not confirmed'
      const vote=decide(central)
      const agreeing=vote?central.filter(v=>v.index===vote.condition&&v.score>=.9):[]
      const tissue=votes.slice(central.length).filter(v=>v.score>=.9&&v.index!==10)
      if(modelFailed||!usable||!supported||Math.min(W*c,H*d)<32||!vote||agreeing.length<Math.max(2,Math.ceil(central.length*2/3))||
        (tissue.length>=2&&tissue.every(v=>v.index!==vote.condition))){
        const candidate=review(metrics,scores,reason)
        if(candidate&&(!uncertain||candidate.confidence>uncertain.confidence))uncertain=candidate
        continue
      }
      const health=Math.round(metrics.greenPct*(vote.condition===9?1:.65))
      return {...metrics,...vote,health,regions:votes.length}
    }
    if(uncertain)return uncertain
    if(scene.tomatoes){
      const {usable,visible,...metrics}=scene
      return review(metrics,[],'Tomato not confirmed')
    }
    reject(usableRegion?'Tomato not confirmed':candidates.length?'Insufficient detail':'No clear foliage')
  }finally{canvas.width=canvas.height=0}
}

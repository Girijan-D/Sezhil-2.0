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
export function measure(data,w,h,split=true) {
  const size=w*h, mask=new Uint8Array(size), queue=new Int32Array(size)
  const work=split?new Uint8Array(size):null
  let green=0,yellow=0,brown=0,edges=0,outline=0
  for(let i=0;i<size;i++){
    const r=data[4*i], g=data[4*i+1], b=data[4*i+2]
    if(i%w && Math.abs(g-data[4*i-3])>18)edges++
    const kind=colorClass(r,g,b)
    if(kind===1) {
      green++;mask[i]=1
      if((i%w&&mask[i-1]!==1)||(i>=w&&mask[i-w]!==1))outline++
    }
    else if(kind===2) mask[i]=2
    else if(kind===3) {yellow++;mask[i]=3}
    else if(r>60 && r<180 && r>g*1.2 && g>b*1.3)brown++
  }
  const counts={leaves:0,tomatoes:0,flowers:0,buds:0,fruits:0}
  let roundGreen=0
  for(let i=0;i<size;i++){
    const kind=mask[i]
    if(!kind)continue
    let bright=0,start=0,end=1,left=w,top=h,right=0,bottom=0
    mask[i]=0;queue[0]=i
    while(start<end){
      const p=queue[start++],x=p%w,y=Math.floor(p/w)
      if(kind===3&&data[p*4]>165&&data[p*4+1]>130&&data[p*4+2]<data[p*4+1]*.48)bright++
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
    if(kind===2 && end>=24 && area>.00012){
      // Look for two rounded lobes joined at a narrow waist along the major axis.
      const major=Math.max(dx,dy),minor=Math.min(dx,dy)
      let pair=false
      if(major>1.5*minor&&major<2.35*minor&&minor>=10&&fill>.52&&fill<.86){
        const widths=new Uint32Array(major)
        for(let k=0;k<end;k++)widths[dx>dy?queue[k]%w-left:Math.floor(queue[k]/w)-top]++
        let peaks=0
        for(const part of [.25,.75])if(widths[Math.floor(major*part)]>minor*.72)peaks++
        const waist=Math.min(...widths.slice(Math.floor(major*.4),Math.ceil(major*.6)))
        pair=peaks===2&&waist<minor*.58&&widths[0]<minor*.6&&widths[major-1]<minor*.6
      }
      if(!fruitShape&&!pair)continue
      // Require nearby foliage and a curved contour for red objects.
      let near=0,corners=0
      const pad=Math.ceil(Math.max(dx,dy)*.65)
      for(let y=Math.max(0,top-pad);y<=Math.min(h-1,bottom+pad);y+=2)
        for(let x=Math.max(0,left-pad);x<=Math.min(w-1,right+pad);x+=2){
          const j=4*(y*w+x)
          if(isGreen(data[j],data[j+1],data[j+2]))near++
        }
      for(let k=0;k<end;k++){
        const u=(queue[k]%w-left+.5)/dx-.5,v=(Math.floor(queue[k]/w)-top+.5)/dy-.5
        if(u*u+v*v>.32)corners++
      }
      if(near>=Math.max(3,end*.012)&&(pair||corners<end*.04)){
        counts.tomatoes+=pair?2:1;counts.fruits+=pair?2:1
      }
    }
    if(kind===3 && bright>end*.55 && area>.00014 && area<.0025 && fill>.3 && Math.min(dx,dy)/Math.max(dx,dy)>.42 && end>=20)counts.flowers++
    if(kind===1){
      if(round && area>.002 && area<.13 && Math.min(dx,dy)/Math.max(dx,dy)>.92 && fill>.72 && fill<.84)roundGreen++
      else if(round && area>.00012 && area<.00042 && end>=24)counts.buds++
      else if(end>=14 && area>.00014 && fill>.09 && Math.min(dx,dy)*7>=Math.max(dx,dy))counts.leaves+=split&&end>90?leafletCores(queue,end,w,h,work):1
    }
  }
  // A lone round seedling leaf is weak evidence for green fruit.
  if(counts.tomatoes)counts.fruits+=roundGreen
  else counts.leaves+=roundGreen
  const greenPct=Math.round(100*green/Math.max(1,green+yellow+brown))
  // A sparse, small whole plant may be one connected silhouette.
  // Use its uncropped footprint as well as the focused leaflet count.
  const sparse=(green/size<.18||counts.leaves<=4&&green/size<.28) && green>=16 && counts.leaves>=1 && counts.leaves<=6
  const stage=counts.tomatoes?'Ripening':counts.fruits?'Fruiting':counts.flowers>=2?'Flowering':counts.buds>=2?'Budding':sparse?'Sapling':'Vegetative'
  const foliage=green/size>.035 || (green/size>.015 && (yellow+brown)/size>.12)
  const usable=foliage && edges/size>.008
  // Report visible symptoms when the disease model cannot identify a class.
  // Colour alone cannot establish a named disease.
  const symptoms=[]
  if(green>=16 && yellow/Math.max(1,green+yellow)>.05)symptoms.push('yellowing')
  if(green>=16 && brown/Math.max(1,green+brown)>.02) symptoms.push('brown patches')
  // Sparse or soft-edged foliage can support counts without a diagnosis.
  const visible=green>=16 && (counts.leaves+counts.buds+counts.fruits-counts.tomatoes)>0 &&
    green/size>.005 && Math.max(outline,edges)>=Math.max(4,size*.00045)
  return {...counts,greenPct,stage,usable,visible,symptoms}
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
    const kind=colorClass(r,g,b)
    if(kind===1){
      pixels[i]=r*.4;pixels[i+1]=g*.6+100;pixels[i+2]=b*.45+30
    }else if(kind===2){
      pixels[i]=245;pixels[i+1]=60;pixels[i+2]=55
    }else if(kind===3){
      pixels[i]=255;pixels[i+1]=206;pixels[i+2]=45
    }else if(r>40&&r<195&&r>g+6&&g>b+5){
      pixels[i]=160;pixels[i+1]=92;pixels[i+2]=44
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
    const kind=colorClass(data[i],data[i+1],data[i+2])
    if(kind===1||kind===3&&data[i]>125&&data[i+1]>110)grid[Math.floor(y/step)*cols+Math.floor(x/step)]++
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
// summed tomato-class scores is evidence only, never a disease diagnosis.
export function review(metrics,scores,reason){
  if(scores.length && scores.every(v=>v.other>=.95))return null
  const confidence=scores.length?Math.round(100*scores.reduce((sum,v)=>sum+v.tomato,0)/scores.length):0
  return {...metrics,condition:-1,health:metrics.health??null,confidence,regions:scores.length,reason}
}
// Provide low-risk care while the cause is being verified.
export function remedy(r){
  const k=r.condition>=0?r.condition:conditions.findIndex(([name])=>name===(r.reason||r.diagnosis))
  if(k===9)return ''
  const care=[
    'Water at the base, avoid handling wet foliage and clean tools between plants.',
    'Keep lower foliage off soil, mulch against splash and improve air circulation.',
    'Avoid moving affected foliage, keep leaves dry and seek same-day confirmation if lesions spread rapidly.',
    'Increase ventilation, reduce condensation and water at the roots.',
    'Reduce soil splash with mulch and keep foliage dry during watering.',
    'Inspect adjacent plants and gently rinse infested leaf undersides if mites are confirmed.',
    'Improve spacing and airflow and avoid overhead irrigation.',
    'Inspect for whiteflies and separate affected seedlings pending confirmation. There is no curative virus spray.',
    'Separate suspect plants, clean tools and avoid handling other plants until the cause is confirmed.'
  ]
  if(care[k])return care[k]
  if(r.stage==='Unknown'||!r.regions)return ''
  if(r.symptoms?.length||Number.isFinite(r.health)&&r.health<99)return 'Keep foliage dry and check for spreading damage.'
  return ''
}
export function scanAdvice(r){
  const lead=conditions[r.condition]||conditions.find(([name])=>name===(r.reason||r.diagnosis))
  let advice=lead?.[1]||'No distinct disease pattern identified.'
  if(!lead&&r.symptoms?.includes('large brown lesion'))advice='Check for blight or physical damage. Rapidly expanding damp patches and white growth underneath warrant prompt inspection.'
  else if(!lead&&r.symptoms?.includes('brown spots'))advice='Check for dark rims or concentric rings and compare nearby leaves.'
  else if(!lead&&r.symptoms?.includes('yellow patches'))advice='Inspect the undersides for pests and check root moisture and nutrient supply.'
  else if(!lead&&Number.isFinite(r.health)&&r.health<99)advice='Possible discoloration. Check for spreading patches and inspect the underside.'
  const care=remedy(r)
  return advice+(care?' Remedy · '+care:'')+(Number.isFinite(r.health)&&r.condition===-1?' Health estimates visibly unaffected leaf area only.':'')
}
export function modelLabel(r){
  if(!r?.regions)return ''
  if(r.condition>=0||conditions.some(([name])=>name===(r.reason||r.diagnosis)))return 'Screening estimate'
  return ''
}
function reject(reason){
  throw Object.assign(Error(reason+'. Frame a well-lit tomato leaf and retry.'),{reason})
}
// Pool class probabilities across two kinds of view. Nested crops share
// pixels, so give the entire group one vote. PlantDoc field errors in
// metrics.json include frequent false Septoria calls on other classes.
// PlantDoc calibration fitted in evaluation.html. Keep original other-crop
// evidence for species rejection. Only rank disease candidates with this head.
const fieldWeights=[[4.63334,-0.00761,-0.44635,0.1237,-0.69124,0.43825,0.00298,-0.0334,0.1973,0.69756,-0.22962,-0.24806],[-0.13113,5.19166,0.41888,0.0829,0.92763,-0.08159,-0.07952,-0.77044,-0.42585,0.11479,-0.46863,0.02016],[-0.29531,0.37406,5.08701,0.63516,-0.57645,0.12598,-0.11255,0.15154,-0.50918,-0.73519,0.26094,-0.07132],[0.01447,0.06326,-0.565,4.83348,-0.07907,0.04391,0.11838,-0.02976,-0.30355,-0.46839,0.41242,-0.11701],[0.16113,0.55906,-0.37941,0.35674,5.25807,0.06647,0.27769,0.18087,0.69895,-0.45805,-0.80596,0.01649],[0.03124,0.033,0.03156,0.02759,0.03521,5.05074,0.04259,0.02488,0.03284,0.01966,-0.00382,-0.01582],[0.04526,0.08178,0.07377,0.07203,0.05234,0.0763,5.05983,0.06694,0.07796,0.06202,0.00973,-0.04254],[0.3186,-0.68926,-0.1691,-0.42088,-0.57478,0.16217,0.08421,5.63784,-0.72682,0.3942,-0.24169,0.34459],[0.60517,-0.8846,0.32543,-0.31723,0.528,-0.60462,-0.6444,-0.58041,5.45049,0.26521,-0.1361,0.34304],[-0.42175,-0.18734,1.00194,-0.08259,0.40106,-0.43845,-0.21037,-0.58579,-0.10859,4.51246,1.09061,-0.05271],[0.03899,0.466,-0.37872,-0.3109,-0.28077,0.16084,0.46116,0.93773,0.61645,0.59573,5.11212,-0.17683]]
function fieldCategories(raw){
  const x=Array(11).fill(0)
  for(const {index,score} of raw)if(index>=0&&index<11)x[index]=score
  const features=[...x.map(p=>Math.log(Math.max(.00001,p))/5),1]
  const logits=fieldWeights.map(w=>w.reduce((sum,v,i)=>sum+v*features[i],0))
  const p=logits.map(v=>Math.exp(v-Math.max(...logits))),total=p.reduce((a,b)=>a+b)
  return p.map((v,index)=>({index,score:v/total})).sort((a,b)=>b.score-a.score)
}
function fieldLead(views){
  const means=[]
  for(const center of [true,false]){
    const group=views.filter(v=>v.center===center)
    if(group.length<2)return
    const mean=Array(11).fill(0)
    for(const {categories} of group)for(const {index,score} of categories)
      if(index>=0&&index<11)mean[index]+=score/group.length
    const best=mean.indexOf(Math.max(...mean))
    if(best>=9||mean[best]<.60||mean[10]>.20)return
    if(group.filter(v=>v.categories[0]?.index===best).length<2)return
    means.push(best)
  }
  if(means[0]===means[1])return conditions[means[0]][0]
}

// Estimate visible damage inside leaf boundaries. Sample a bounded grid
// and require foliage on opposing sides to exclude exposed soil.
function leafSurface(data,w,h){
  const step=Math.max(1,Math.ceil(Math.max(w,h)/240))
  const cols=Math.ceil(w/step),rows=Math.ceil(h/step),n=cols*rows
  const grid=new Uint8Array(n),marked=new Uint8Array(n)
  let tissue=0,brown=0,yellow=0,largest=0
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const i=4*step*(y*w+x),r=data[i],g=data[i+1],b=data[i+2],p=y*cols+x
    if(isGreen(r,g,b)){grid[p]=1;tissue++}
    else if(r>=g*.96&&g>b*1.65&&g>90&&r<1.22*g)grid[p]=2
    else if(r>=g*.95&&r<215&&g>=b*.95&&r<g*1.7&&g>25&&b>12&&r-b>=4)grid[p]=3
  }
  const reach=Math.ceil(Math.min(cols,rows)*(tissue<n*.28 ? .07 : .18))
  function green(x,y,dx,dy){
    for(let k=1;k<=reach;k++){
      x+=dx;y+=dy
      if(x<0||y<0||x>=cols||y>=rows)return false
      if(grid[y*cols+x]===1)return true
    }
    return false
  }
  if(tissue<Math.max(120,n*.045))return {health:null,symptoms:[]}
  for(let p=0;p<n;p++)if(grid[p]>=2){
    const x=p%cols,y=Math.floor(p/cols)
    let pairs=0
    for(const [dx,dy] of [[1,0],[0,1],[1,1],[1,-1]]){
      if(green(x,y,dx,dy)&&green(x,y,-dx,-dy))pairs++
    }
    // Sparse field backgrounds can show soil between different leaves.
    if(pairs>=(tissue<n*.28?3:2))marked[p]=grid[p]
  }
  const q=new Int32Array(n)
  for(let p=0;p<n;p++)if(marked[p]){
    let count=1,dark=0;q[0]=p;marked[p]=0
    for(let j=0;j<count;j++){
      const v=q[j];if(grid[v]===3)dark++
      for(const u of [v-cols,v+cols,v-1,v+1])if(marked[u]&&Math.abs(u%cols-v%cols)<=1){marked[u]=0;q[count++]=u}
    }
    if(count<Math.max(6,tissue*.0006))continue
    brown+=dark;yellow+=count-dark;largest=Math.max(largest,dark)
  }
  const symptoms=[]
  if(brown/tissue>.008)symptoms.push(largest/tissue>.025?'large brown lesion':'brown spots')
  if(yellow/tissue>.025)symptoms.push('yellow patches')
  return {symptoms,health:Math.round(100*tissue/(tissue+brown+yellow))}
}

// Relative visual index only. Compare textured earth below foliage with
// foliage in the same exposure. Withhold on sparse or inconsistent soil.
function soilIndex(data,w,h){
  const tiles=Array.from({length:40},()=>[]),leaf=[]
  for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
    const i=4*(y*w+x),r=data[i],g=data[i+1],b=data[i+2],light=(r+2*g+b)/4
    if(isGreen(r,g,b))leaf.push(light)
    else if(y>=h/2&&light>22&&light<190&&r>g+3&&g>b+2&&r<g*1.6&&g<b*2&&r-b>10&&colorClass(r,g,b)===0){
      tiles[Math.floor(8*x/w)+8*Math.floor(10*y/h-5)].push(light)
    }
  }
  if(leaf.length<60)return
  const median=v=>v.sort((a,b)=>a-b)[v.length>>1]
  const ref=median(leaf),samples=[]
  for(const tile of tiles){
    if(tile.length<Math.max(12,w*h/1800))continue
    const mid=median(tile),spread=tile[Math.floor(.85*tile.length)]-tile[Math.floor(.15*tile.length)]
    if(spread>=7&&spread<=80)samples.push(mid)
  }
  if(samples.length<3||ref<50||ref>220)return
  const soil=median(samples)
  if(median(samples.map(v=>Math.abs(v-soil)))>soil*.3||soil>=ref)return
  return 5*Math.round(20*(1-soil/ref))
}

// Require textured foliage with curved or branching boundaries. Reject
// featureless solid rectangles even when the background has many edges.
function plantShape(data,w,h){
  let green=0,detail=0,bends=0
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=(y*w+x)*4,g=data[i+1]
    if(!isGreen(data[i],g,data[i+2]))continue
    green++
    const on=j=>isGreen(data[j],data[j+1],data[j+2])
    if(on(i-4)!==on(i+4)&&on(i-4*w)!==on(i+4*w))bends++
    if(on(i+4)&&on(i+4*w)&&Math.abs(g-data[i+5])+Math.abs(g-data[i+4*w+1])>10)detail++
  }
  return green>=60&&detail>green*.025&&bends>=Math.max(7,Math.sqrt(green)*.25)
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
    notify('Locating foliage and fruit',25)
    const pixels=sample([0,0,1,1],Math.min(896,Math.max(W,H)))
    const candidates=regions(pixels,canvas.width,canvas.height)
    // Look outside the green crop as well. Ripe fruit often hangs below
    // the last leaves, and a fruit-only shot has no foliage crop at all.
    const scene=measure(pixels,canvas.width,canvas.height)
    const moisture=soilIndex(pixels,canvas.width,canvas.height)
    let usableRegion=false,uncertain,modelFailed=false
    if(!candidates.length && scene.visible)candidates.push([0,0,1,1])
    for(const roi of candidates){
      const [a,b,c,d]=roi
      if(Math.min(W*c,H*d)<10)continue
      const view=sample(roi,Math.min(640,Math.max(W*c,H*d)))
      const {usable,visible,...metrics}=measure(view,canvas.width,canvas.height)
      if((!visible&&!usable)||!plantShape(view,canvas.width,canvas.height))continue
      if(moisture!=null)metrics.moisture=moisture
      usableRegion=true
      Object.assign(metrics,leafSurface(view,canvas.width,canvas.height))
      // Assess the plant footprint before the close crop magnifies it.
      // Small round green regions alone cannot distinguish buds from leaflets.
      if(!metrics.tomatoes && !metrics.fruits && metrics.flowers<2 && metrics.leaves){
        const width=canvas.width,height=canvas.height
        const xs=new Uint32Array(width),ys=new Uint32Array(height)
        let green=0
        for(let i=0;i<width*height;i++){
          if(!isGreen(view[i*4],view[i*4+1],view[i*4+2]))continue
          const px=i%width,py=Math.floor(i/width)
          green++;xs[px]++;ys[py]++
        }
        // Ignore isolated grass and edge speckles when estimating canopy span.
        function extent(hist){
          const tail=green*.025
          let lo=0,hi=hist.length-1,sum=0
          while(lo<hi&&sum+hist[lo]<=tail)sum+=hist[lo++]
          sum=0
          while(hi>lo&&sum+hist[hi]<=tail)sum+=hist[hi--]
          return [lo,hi]
        }
        const [left,right]=extent(xs),[top,bottom]=extent(ys)
        const spanX=(right-left+1)/width,spanY=(bottom-top+1)/height
        const isolated=a+c*left/width>.015&&b+d*top/height>.015&&
          a+c*(right+1)/width<.985&&b+d*(bottom+1)/height<.985
        const footprint=green*c*d/(width*height)
        const area=spanX*c*spanY*d
        const openCanopy=footprint/Math.max(.001,area)<.45
        const smallPlant=area<.48&&footprint<.16
        const closerSeedling=openCanopy&&metrics.leaves>=3&&metrics.leaves<=21&&area<.66&&footprint<.21
        // Tolerate one clipped edge on a sparse seedling. Ignore round
        // leaflet buds when the whole plant has a compact footprint.
        const borders=[a+c*left/width,b+d*top/height,1-a-c*(right+1)/width,1-b-d*(bottom+1)/height]
        const compact=borders.filter(v=>v>.015).length>=3&&area<.38&&footprint<.12&&openCanopy
        if(metrics.leaves<=24&&((isolated&&(smallPlant||closerSeedling))||compact)){
          metrics.stage='Sapling'
        }
      }
      if(candidates.length===1&&scene.tomatoes>metrics.tomatoes){
        metrics.fruits+=scene.tomatoes-metrics.tomatoes
        metrics.tomatoes=scene.tomatoes
        metrics.stage='Ripening'
      }
      if(!classifier&&!modelFailed){
        notify('Loading MediaPipe',38)
        try{classifier=await load()}catch{modelFailed=true}
      }
      // Keep outline votes separate from partial tissue. A corner tile
      // may contain soil or a different species even after focusing.
      const tiles=[[0,0,1,1],[.04,.04,.92,.92],[.08,.08,.84,.84],[.13,.13,.74,.74],[.18,.18,.64,.64]]
      // Long views distort single leaves when resized to the square model.
      // Inspect the densest textured foliage patch at its natural aspect ratio.
      const patch=focusPatch(view,canvas.width,canvas.height)
      if(patch)tiles.push(patch)
      // Give small leaves within a busy scene an additional close view.
      if(patch&&Math.min(W*c*patch[2],H*d*patch[3])>=128){
        const [x0,y0,pw,ph]=patch
        for(const offset of [.08,.42])tiles.push([x0+offset*pw,y0+.25*ph,pw*.5,ph*.5])
      }
      if(Math.min(W*c,H*d)>180)for(const u of [0,.42])for(const v of [0,.42])tiles.push([u,v,.58,.58])
      if(W*c>H*d*1.25){const p=H*d/(W*c);tiles.push([0,0,p,1],[1-p,0,p,1])}else if(H*d>W*c*1.25){const q=W*c/(H*d);tiles.push([0,0,1,q],[0,1-q,1,q])}
      const votes=[],central=[],scores=[],views=[]
      for(const [i,[u,v,p,q]] of tiles.entries()){
        if(modelFailed)break
        const tile=sample([a+c*u,b+d*v,c*p,d*q],160)
        const detail=measure(tile,160,160,false)
        if(!detail.usable&&!detail.visible)continue
        notify('MediaPipe · checking region '+(scores.length+1),45+45*(candidates.indexOf(roi)+(i+1)/tiles.length)/candidates.length)
        await new Promise(resolve=>setTimeout(resolve,0))
        let categories
        try{categories=classifier.classify(canvas).classifications[0].categories}
        catch{modelFailed=true;classifier=null;break}
        const [top,second]=categories
        if(!top)continue
        if(detail.usable)views.push({categories:fieldCategories(categories),center:i<5||i===5&&!!patch})
        scores.push({center:i<5||i===5&&!!patch,tomato:categories.filter(v=>v.index>=0&&v.index<10).reduce((sum,v)=>sum+v.score,0),
          other:categories.find(v=>v.index===10)?.score??0})
        if(detail.usable&&(!second||top.score-second.score>=.2)){
          votes.push(top)
          if(i<5||i===5&&patch)central.push(top)
        }
      }
      if(scores.filter(v=>v.tomato>=.20).length<2)continue
      const core=central.filter(v=>v.index!==10&&v.score>=.6)
      const supported=core.length>=2&&core.length*2>central.length
      // Use calibrated consensus across full and partial views, with raw
      // species support. Never relabel a rejected background as tomato.
      const calibrated=fieldLead(views)
      const lead=usable&&supported&&Math.min(W*c,H*d)>=48&&(calibrated||possibleDisease(votes))
      const reason=modelFailed?'Analysis unavailable':lead||(supported?'Mixed symptoms':scores.filter(v=>v.center&&v.tomato>=.25).length>=2?'Possible tomato':'Tomato not confirmed')
      const vote=decide(central)
      const agreeing=vote?central.filter(v=>v.index===vote.condition&&v.score>=.9):[]
      const tissue=votes.slice(central.length).filter(v=>v.score>=.9&&v.index!==10)
      if(modelFailed||!usable||!supported||Math.min(W*c,H*d)<32||!vote||agreeing.length<Math.max(2,Math.ceil(central.length*2/3))||
        (tissue.length>=2&&tissue.every(v=>v.index!==vote.condition))){
        const candidate=review(metrics,scores,reason)
        if(candidate&&lead&&calibrated===lead){
          const k=conditions.findIndex(([name])=>name===lead)
          candidate.confidence=Math.round(100*views.reduce((sum,v)=>sum+v.categories.find(c=>c.index===k).score,0)/views.length)
        }
        if(candidate&&lead&&!calibrated&&votes.some(v=>conditions[v.index]?.[0]===lead)){
          const matching=votes.filter(v=>conditions[v.index]?.[0]===lead)
          candidate.confidence=Math.round(100*matching.reduce((n,v)=>n+v.score,0)/matching.length)
        }
        // A small secondary patch must not overrule conflicting evidence on the main plant.
        if(candidate&&!modelFailed&&(supported||core.length>=2||candidate.confidence>=50))return candidate
        if(candidate&&(!uncertain||candidate.confidence>uncertain.confidence))uncertain=candidate
        continue
      }
      // Require independent support before reporting disease from a secondary
      // crop when the primary plant was inconclusive.
      if(uncertain&&vote.condition!==9&&agreeing.length<5)return uncertain
      // Field measurements do not calibrate health from pigment. Store a
      // review lead using the existing nullable-health Firestore schema.
      return {...metrics,condition:-1,confidence:vote.confidence,health:metrics.health,
        reason:calibrated&&conditions[vote.condition]?.[0]!==calibrated?'Mixed symptoms':vote.condition===9?'Mixed symptoms':conditions[vote.condition][0],regions:votes.length}
    }
    if(uncertain)return uncertain
    reject(usableRegion?'Tomato not confirmed':candidates.length?'Insufficient detail':'No clear foliage')
  }finally{canvas.width=canvas.height=0}
}

// Use the original RGB samples for both detection and display. Never feed
// the false-color overlay back into the classifier.
function colorClass(r,g,b){
  if(isGreen(r,g,b))return 1
  if(r>94 && r>1.44*g && r>1.7*b && r-g>48 && r>1.15*b+45)return 2
  if(r>95 && g>80 && r>=g*.94 && r<g*1.42 && g>b*1.7)return 3
  return 0
}

// Erode narrow stems, then count substantial cores inside this component.
// The queue contains only pixels from the current connected silhouette.
function leafletCores(queue,n,w,h,work){
  const radius=Math.max(1,Math.min(Math.ceil(Math.min(w,h)/36),Math.round(Math.sqrt(n)*.075)))
  if(radius<3)return countCores(queue,n,w,h,work,radius)
  // A single erosion width can join petioles or erase small leaflets.
  const votes=[.65,1,1.25].map(scale=>countCores(queue,n,w,h,work,Math.round(radius*scale)))
  return votes.sort((a,b)=>a-b)[1]
}
function countCores(queue,n,w,h,work,radius){
  for(let i=0;i<n;i++)work[queue[i]]=1
  for(let i=0;i<n;i++){
    const p=queue[i],x=p%w
    if(x<radius||x+radius>=w)continue
    let solid=true
    for(let d=1;d<=radius;d++){
      if(!work[p-d]||!work[p+d]||!work[p-d*w]||!work[p+d*w]){solid=false;break}
    }
    if(solid)work[p]=2
  }
  let count=0
  const stack=[]
  for(let i=0;i<n;i++){
    const seed=queue[i]
    if(work[seed]!==2)continue
    work[seed]=1;stack.push(seed)
    let area=0
    while(stack.length){
      const p=stack.pop()
      area++
      for(const q of [p-1,p+1,p-w,p+w]){
        if(work[q]===2){work[q]=1;stack.push(q)}
      }
    }
    if(area>=Math.max(8,w*h*.00006,Math.min(n*.018,w*h*.0015)))count++
  }
  for(let i=0;i<n;i++)work[queue[i]]=0
  return Math.max(1,count)
}

export function diseaseLabel(r){
  if(!r)return 'Awaiting scan'
  if(r.condition>=0)return conditions[r.condition]?.[0]||'Uncertain'
  const name=r.reason||r.diagnosis
  if(conditions.slice(0,9).some(([label])=>name===label))return 'Tomato · possible '+name+' · verify'
  if(name==='Tomato not confirmed'&&r.stage!=='Unknown')return 'Foliage detected · '+(r.symptoms?.join(' and ')||(r.health!=null&&r.health<99?'possible discoloration':'species uncertain'))
  if(name==='Tomato not confirmed'||name==='Analysis unavailable'||r.stage==='Unknown')return name||'No clear foliage'
  const subject=name==='Possible tomato'?'Possible tomato':r.regions&&r.confidence>=80?'Likely tomato':'Leaf screening'
  const signs=r.symptoms?.join(' and ')||(Number.isFinite(r.health)&&r.health<99?'possible discoloration':'no distinct disease pattern')
  return subject+' · '+signs
}

// Show a lead only when independent scales agree on the same symptom.
// Keep condition=-1, health unset and the review status for such readings.
export function possibleDisease(votes){
  const grouped=new Map()
  for(const v of votes){
    if(v.index<0||v.index>=9||v.score<.65)continue
    grouped.set(v.index,(grouped.get(v.index)||0)+1)
  }
  for(const [index,count] of grouped){
    if(count>=3&&count>=votes.length*.6)return conditions[index][0]
  }
}

export function scanMeter(anchor){
  const wrap=document.createElement('div'),label=document.createElement('div')
  const bar=document.createElement('progress')
  wrap.className='scan-meter';wrap.hidden=true
  label.setAttribute('role','status')
  bar.max=100;bar.setAttribute('aria-label','Scan progress')
  wrap.append(label,bar);anchor.after(wrap)
  return (value,stage)=>{
    wrap.hidden=value==null
    if(wrap.hidden)return
    const percent=Math.round(value)
    const text=stage+' · '+percent+'%'
    if(label.textContent!==text)label.textContent=text
    bar.value=percent
  }
}

// A tap counts one visible leaflet. Mapping includes the letterboxing
// introduced by object-fit:contain on narrow displays.
export function leafCounter(canvas,anchor,change){
  const tools=document.createElement('div'),label=document.createElement('span')
  const undo=document.createElement('button'),reset=document.createElement('button')
  const legend=document.createElement('small')
  legend.textContent='Green · foliage    /    Yellow · yellow tissue or flowers    /    Red · red regions / Brown · soil or discolored tissue'
  tools.className='leaf-tools';tools.hidden=true
  label.setAttribute('role','status')
  undo.textContent='Undo';reset.textContent='Reset'
  undo.type=reset.type='button'
  tools.append(legend,label,undo,reset);anchor.after(tools)
  let points=[],base
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  function paint(){
    if(base)ctx.putImageData(base,0,0)
    const radius=Math.max(3,canvas.width*.022)
    ctx.font='bold '+radius+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
    points.forEach(([x,y],i)=>{
      ctx.beginPath();ctx.arc(x,y,radius,0,2*Math.PI)
      ctx.fillStyle='#06352e';ctx.fill()
      ctx.strokeStyle='white';ctx.lineWidth=radius*.13;ctx.stroke()
      ctx.fillStyle='white';ctx.fillText(String(i+1),x,y)
    })
    label.textContent=points.length?'Marked leaves · '+points.length:'Tap each green leaflet to count'
    undo.disabled=reset.disabled=!points.length
    change(points.length,points.map(([x,y])=>[x/canvas.width,y/canvas.height]))
  }
  canvas.onclick=e=>{
    e.stopPropagation()
    if(!base)return
    const rect=canvas.getBoundingClientRect(),w=base.width,h=base.height
    const scale=Math.min(rect.width/w,rect.height/h)
    const x=Math.floor((e.clientX-rect.left-rect.width/2)/scale+w/2)
    const y=Math.floor((e.clientY-rect.top-rect.height/2)/scale+h/2)
    if(x<0||y<0||x>=w||y>=h)return
    const hit=points.findIndex(([a,b])=>Math.hypot(a-x,b-y)<=Math.max(3,w*.022))
    if(hit>=0)points.splice(hit,1)
    else{
      const i=4*(y*w+x),p=base.data
      if(p[i+1]<115||p[i+1]<=p[i]||p[i+1]<=p[i+2]){
        label.textContent='Tap green tissue · '+points.length+' marked';return
      }
      points.push([x,y])
    }
    paint()
  }
  undo.onclick=()=>{points.pop();paint()}
  reset.onclick=()=>{points=[];paint()}
  return (enabled,initial=[])=>{
    points=initial.map(([x,y])=>[x*canvas.width,y*canvas.height]);base=null
    tools.hidden=!enabled
    if(enabled)base=ctx.getImageData(0,0,canvas.width,canvas.height)
    paint()
  }
}

function focusPatch(pixels,w,h){
  const side=Math.floor(Math.min(w,h)*.64)
  if(side<64)return null
  let best=0,box
  for(let row=0;row<3;row++)for(let col=0;col<3;col++){
    const left=Math.floor((w-side)*col/2),top=Math.floor((h-side)*row/2)
    let green=0,symptoms=0,edges=0
    for(let y=top;y<top+side;y+=3)for(let x=left;x<left+side;x+=3){
      const i=(y*w+x)*4
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2],color=colorClass(r,g,b)
      if(color===1){
        green++
        if(x>0&&Math.abs(g-pixels[i-3])>14)edges++
      }else if(color===3||r>g*1.2&&g>b*1.3&&r<170)symptoms++
    }
    const quality=green+Math.min(symptoms*2,green*.55)+Math.min(edges*3,green*.4)
    if(green>side*side/90&&quality>best){
      best=quality;box=[left/w,top/h,side/w,side/h]
    }
  }
  return box
}

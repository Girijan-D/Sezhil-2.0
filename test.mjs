import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {frameStore} from './frames.mjs'
import {report} from './frontend/table.mjs'
import {possibleDisease,diseaseLabel,regions,greenLayer,decide,review,modelLabel,measure,validId,interval} from './scan.mjs'
import {payload,send,restoreRecords,retained,retryQueue} from './sync.mjs'

const record={id:'B2V3P11',time:1788441122334,leaves:12,tomatoes:3,flowers:2,buds:3,
  fruits:4,greenPct:90,health:90,condition:9,confidence:93,regions:5,stage:'Ripening'}
test('position and cadence',()=>{
  assert.equal(interval,300000)
  assert.ok(validId('B123V2P01'))
  for(const bad of ['B1V1','B1V2Pa','V2P1B1','B1V1P1/x',' B1V1P1'])assert.equal(validId(bad),false)
})
test('other crops, weak votes and disagreement',()=>{
  const good={index:9,score:.94},other={index:10,score:.999}
  assert.equal(decide([]),null)
  assert.equal(decide([other,other,good]),null)
  assert.equal(decide([{index:2,score:.79}]),null)
  assert.equal(decide([good,{index:2,score:.91}]).condition,-1)
  assert.equal(decide([good,other,good]).condition,9)
})
test('color and shape estimates',()=>{
  const data=new Uint8ClampedArray(128*128*4)
  assert.equal(measure(data,128,128).usable,false)
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    if(x<50 && y<105)data.set([60,170,39,255],(x+y*128)*4)
    if((x-94)**2+(y-64)**2<16**2)data.set([224,62,44,255],(x+y*128)*4)
  }
  const m=measure(data,128,128)
  assert.equal(m.leaves,1); assert.equal(m.fruits,1);assert.equal(m.tomatoes,1)
  assert.equal(m.stage,'Ripening')
})
test('allowlisted scan payload, including re-export of uncertain scans',()=>{
  const clean=payload({...record,photo:'test',blob:'test',apiKey:'test',gps:'test'})
  assert.deepEqual(clean,{...record,version:1,diagnosis:'Healthy appearance',source:'Manual',status:'Healthy'})
  assert.throws(()=>payload({...record,stage:'data:image/png'}))
  assert.throws(()=>payload({...record,leaves:'data:image/jpeg'}))
  const u=payload({...record,condition:-1,health:null})
  assert.deepEqual(payload(u),u)
})
test('Firestore receives typed readings only',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push({url,init})
    return Response.json({})
  })
  await send({...record,image:'data:image/png;base64,abc'})
  assert.equal(calls.length,1)
  const {writes}=JSON.parse(calls[0].init.body)
  assert.ok(writes[1].update.name.endsWith('/latest/B2V3P11'))
  assert.deepEqual(writes[0].update.fields,writes[1].update.fields)
  assert.match(writes[0].update.name,/scans\/B2V3P11-/)
  const {fields}=writes[0].update
  assert.deepEqual(Object.keys(fields),Object.keys(payload(record)))
  assert.deepEqual(fields.id,{stringValue:record.id})
})


test('multiple scales isolate a small subject on a neutral screen',()=>{
  for(const size of [10,70,218]){
    const data=new Uint8ClampedArray(320*240*4).fill(123)
    for(let y=0;y<size;y++)for(let x=0;x<size;x++)data.set([52,121,31,255],((y+7)*320+x+60)*4)
    data.set([0,255,0,255],0)
    const [box]=regions(data,320,240)
    assert.ok(box&&box[0]>0&&box[2]<size/320+.35)
    greenLayer(data)
    assert.ok(data[4]<65)
    assert.ok(data[((7*320)+60)*4+1]>150)
  }
})
test('no detection never becomes a zero measurement or a healthy score',()=>{
  const no=payload({...record,source:'Pi',condition:-1,confidence:0,regions:0,stage:'Unknown',reason:'No clear foliage'})
  assert.equal(no.health,undefined)
  assert.equal(no.leaves,undefined)
  assert.equal(no.status,'Needs review')
  assert.equal(payload(no).diagnosis,'No clear foliage')
})
test('last preview survives missed scans and reconnects until replaced',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000000})
  const changes=[],store=frameStore(frame=>changes.push(frame?.time))
  const one=Uint8Array.of(12,77),two=Uint8Array.of(95,32)
  store.put({time:Date.now(),bytes:one})
  t.mock.timers.tick(24*60*60*1000)
  assert.equal(store.get().bytes,one)
  assert.deepEqual([...one],[12,77])
  const stale=Uint8Array.of(38)
  store.put({time:999999,bytes:stale})
  assert.deepEqual([...stale],[0])
  assert.equal(store.get().bytes,one)
  store.put({time:Date.now(),bytes:two})
  assert.deepEqual([...one],[0,0])
  assert.deepEqual(changes,[1000000,Date.now()])
  assert.equal(store.get().bytes,two)
  store.clear()
  assert.equal(store.get(),null)
  assert.deepEqual([...two],[0,0])
  assert.equal(changes.length,2)
})
test('history CSV contains all measurements and excludes images',()=>{
  const csv=report([{...record,jpeg:'private',source:'Pi'}])
  assert.match(csv,/Healthy appearance/)
  assert.match(csv,/B2V3P11-1788441122334/)
  assert.doesNotMatch(csv,/private/)
})


test('weak leaf evidence keeps estimates without claiming disease or health',()=>{
  const {health,condition,confidence,...metrics}=record
  const scores=[{tomato:.07,other:.31},{tomato:.11,other:.42}]
  const row=payload(review(metrics,scores,'Tomato not confirmed'))
  assert.equal(row.confidence,9)
  assert.equal(row.health,undefined)
  assert.equal(row.leaves,12)
  assert.equal(row.condition,-1)
  assert.match(modelLabel(row),/9% top tomato class/)
  assert.match(report([row]),/Needs review.*Tomato not confirmed.*"9"/)
  assert.equal(review({...metrics,tomatoes:0},[{tomato:.01,other:.99}],'Tomato not confirmed'),null)
})
test('ripe fruit can be counted without green foliage',()=>{
  const data=new Uint8ClampedArray(256*256*4)
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    if((x-80)**2+(y-100)**2<20**2 || (x-200)**2+(y-200)**2<5**2)
      data.set([207,90,46,255],4*(x+y*256))
  }
  const metrics=measure(data,256,256)
  assert.equal(metrics.tomatoes,2)
  assert.equal(metrics.stage,'Ripening')
  assert.equal(metrics.leaves,0)
  assert.equal(metrics.usable,false)
  assert.equal(modelLabel(review(metrics,[],'Tomato not confirmed')),'')
})
test('a tiny patch can be located without accepting a flat green screen',()=>{
  const pixels=new Uint8ClampedArray(64*64*4)
  for(let y=0;y<4;y++)for(let x=0;x<4;x++)pixels.set([39,126,56,255],4*(x+y*64))
  assert.equal(regions(pixels,64,64).length,1)
  pixels.fill(126)
  for(let y=12;y<20;y++)for(let x=12;x<22;x++)pixels.set([39,126,56,255],4*(x+y*64))
  assert.equal(measure(pixels,64,64).visible,true)
  for(let i=0;i<pixels.length;i+=4)pixels.set([39,126,56,255],i)
  assert.equal(measure(pixels,64,64).visible,false)
})

test('small isolated plant and mature canopy retain distinct stages in Firebase',()=>{
  const data=new Uint8ClampedArray(160*160*4)
  function leaf(x,y,w,h){
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set([38,158,52,255],4*(j*160+i))
  }
  leaf(55,43,17,9);leaf(80,44,18,8)
  const small=measure(data,160,160)
  assert.equal(small.stage,'Sapling')
  assert.equal(payload({...record,...small}).stage,'Sapling')
  leaf(10,62,125,80)
  assert.equal(measure(data,160,160).stage,'Vegetative')
})

test('recover interrupted uploads and retain unsent readings past the history limit',()=>{
  const synced={...record,state:'Synced'}
  const rows=restoreRecords(JSON.stringify([...Array(500).fill(synced),null,
    {...record,state:'Syncing'},synced,{...record,state:'Local'}]))
  assert.equal(rows.length,502)
  assert.deepEqual(rows.slice(500).map(r=>r.state),['Sync failed','Sync failed'])
  rows[500].state='Synced'
  assert.equal(retained(rows).length,501)
  assert.deepEqual(restoreRecords('{'),[])
})
test('failed uploads rotate in bounded batches even if the first ten never succeed',async()=>{
  const rows=Array.from({length:14},(_,i)=>({i,state:'Sync failed'}))
  const drain=retryQueue(),seen=[]
  const attempt=async row=>{seen.push(row.i)}
  await drain(rows,attempt)
  assert.equal(seen.length,10)
  rows[2].state='Syncing'
  await drain(rows,attempt)
  assert.deepEqual(seen.slice(10,13),[3,1,0])
  assert.equal(new Set(seen).size,13)
})

test('color map distinguishes green, red, yellow and neutral background',()=>{
  const rgba=new Uint8ClampedArray([45,128,25,255,200,40,25,255,222,190,40,255,80,80,80,255])
  greenLayer(rgba)
  assert.ok(rgba[1]>rgba[0]&&rgba[4]>rgba[5]&&rgba[8]>200&&rgba[9]>180&&rgba[12]<35)
})
test('thin stems do not fuse two substantial leaflet cores',()=>{
  const data=new Uint8ClampedArray(160*160*4)
  for(let y=0;y<160;y++)for(let x=0;x<160;x++){
    if((y===85&&x>=44&&x<=110)||((x-44)/22)**2+((y-85)/12)**2<1||((x-110)/22)**2+((y-85)/12)**2<1)
      data.set([45,155,33,255],4*(x+160*y))
  }
  const m=measure(data,160,160)
  assert.equal(m.leaves,2)
  assert.equal(m.stage,'Sapling')
})
test('possible symptoms require agreement and stay unconfirmed after sync',()=>{
  const vote={index:1,score:.78}
  assert.equal(possibleDisease([vote,{index:2,score:.9}]),undefined)
  const reason=possibleDisease([vote,vote,vote])
  const item=payload({...record,reason,confidence:78,condition:-1,health:null})
  assert.equal(item.status,'Needs review')
  assert.equal(item.health,undefined)
  assert.match(diseaseLabel(item),/Possible Early blight/)
  assert.deepEqual(payload(item),item)
})

test('automatic leaf count separates thicker stems and ignores isolated stalks at two scales',()=>{
  for(const scale of [1,2]){
    const w=180*scale,data=new Uint8ClampedArray(w*w*4)
    for(let y=0;y<w;y++)for(let x=0;x<w;x++){
      const a=x/scale,b=y/scale
      const stem=(a>=35&&a<=145&&Math.abs(b-90)<=2)||(a<4&&b>25&&b<145)
      const leaf=[35,90,145].some(center=>((a-center)/21)**2+((b-90)/13)**2<=1)
      if(stem||leaf)data.set([50,155,39,255],(y*w+x)*4)
    }
    assert.equal(measure(data,w,w).leaves,3)
  }
})

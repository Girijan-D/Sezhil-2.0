import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {frameStore} from './frames.mjs'
import {report} from './frontend/table.mjs'
import {regions,greenLayer,decide,measure,validId,interval} from './scan.mjs'
import {payload,send} from './sync.mjs'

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

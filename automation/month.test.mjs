import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {plan,render} from './month.mjs'
const html = readFileSync('index.html','utf8')
const run = plan(new Date('2026-12-26T22:01Z'))
test('Israel winter, Friday deferral and rollover',()=>{
  assert.deepEqual(run,{today:'2026-12-27',due:true,target:'2027-01'})
  for(const d of [25,26,28]) assert.equal(plan(new Date('2026-12-'+d+'T08:00Z')).due,false)
})
test('summer and Saturday',()=>{
  assert.equal(plan(new Date('2026-07-25T21:01Z')).due,true)
  assert.equal(plan(new Date('2026-08-24T21:01Z')).due,true)
})
const members = Array.from({length:6},(_,i)=>({id:'00000000-0000-0000-0000-00000000000'+i,shared:i===5,firstName:'דוגמה',publicAllowed:true}))
const event = {date:'2027-01-02',group:'A & B',groupId:2,online:true,start:'09:00',end:'10:00',
  url:'https://www.bizmakebiz.co.il/Groups/2/Events/1/',count:6,ids:members.map(m=>m.id),popupRead:true}
const data = {month:run.target,complete:true,rosterComplete:true,total:1,events:[event],members}
const build = patch=>render(html,{...data,...patch},run)
test('template, privacy, shared account, all six, idempotence',()=>{
  const out = build({})
  assert.equal(out.split('</style>')[0].split('<style>')[1],html.split('</style>')[0].split('<style>')[1])
  assert.ok(out.includes('ינואר 2027') && out.includes('A &amp; B') && out.includes('פרופיל משותף'))
  assert.equal(out.match(/דוגמה/g).length,5)
  assert.ok(!out.includes(members[0].id))
  assert.equal(render(out,data,{...run,today:'2026-12-28'}),out)
})
test('exclude home and order by date',()=>{
 const out=build({total:3,events:[event,{...event,groupId:79,url:event.url.replace('/2/','/79/').replace('/1/','/2/')},{...event,date:'2027-01-01',url:event.url.replace('/1/','/3/')}]})
 assert.ok(!out.includes('/79/') && out.indexOf('/Events/3/') < out.indexOf('/Events/1/'))
})
test('empty requires confirmation',()=>{
 assert.throws(()=>build({total:0,events:[]}))
 assert.match(build({total:0,events:[],confirmedEmpty:true}),/אין מפגשי/)
})
test('reject incomplete and unverified data',()=>{
 for(const patch of [{complete:false},{rosterComplete:false},{members:members.slice(1)},{total:2},{month:'2026-12'},{members:members.map(m=>({...m,publicAllowed:false}))}]) assert.throws(()=>build(patch))
 for(const patch of [{count:4},{popupRead:false},{ids:Array(6).fill(members[0].id)},{date:'2027-01-32'},{url:'https://example.org/'},{start:'25:00'}]) assert.throws(()=>build({events:[{...event,...patch}]}))
})

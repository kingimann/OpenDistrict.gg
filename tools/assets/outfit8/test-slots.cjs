// Run with Node. Stub browser loading because this test only checks data transitions.
const assert = require('node:assert/strict')
global.DISTRICT_ASSETS = 'assets/'
global.Image = class { decode(){return new Promise(()=>{})} }
require('../../../client/art/outfit8/wardrobe.js')
const W = global.Wardrobe
assert.deepEqual(W.catalog,require('../../../client/art/outfit8/catalog.json'))
assert.deepEqual(W.motions,require('../../../client/art/outfit8/motions.json'))
assert.equal(new Set(W.catalog.map(x=>x.id)).size, W.catalog.length)
const keys = {
  head:['head','hairColor'],hat:['hat','hatColor'],top:['top','topColor','fabric'],legs:['legs','legColor','legFabric'],
  shoes:['shoes','shoeColor'],gloves:['gloves','gloveColor'],bag:['bag','bagColor'],glasses:['glasses']
}
let runs = 0
for (const body of [0,1]){
 const defaults=W.basics(body)
 const base=Object.freeze({...require('./Field.json'),body,wear:3,skin:5,glasses:3,legFabric:2,hatColor:7,gloveColor:8,bagColor:9,topColor:11,hairColor:6})
 for (const {id,slot,values} of W.catalog){
   const dressed=Object.freeze(W.equip(base,id))
   assert.deepEqual(dressed,{...base,...values})
   assert.deepEqual(W.clean(dressed),dressed)
   const removed=Object.freeze(W.remove(dressed,slot))
   for (const k of Object.keys(dressed))assert.equal(removed[k],keys[slot].includes(k)?defaults[k]:dressed[k],id+' '+k)
   const other=slot==='legs'?'top-2-wildflower':'legs-1-woodland'
   const changed=W.equip(removed,other)
   assert.deepEqual(W.restore(changed,slot,dressed),W.equip(dressed,other))
   runs++
 }
}
assert.throws(()=>W.remove(W.basics(),'fake'),RangeError)
assert.throws(()=>W.equip(W.basics(),'fake'),RangeError)
console.log(runs+' equip / remove / swap / restore checks passed')

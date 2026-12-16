// Run after compiling client/src with tsc. No server required.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { Gait, layers, pointer, selectLayers, wrap } from "../client/dist/extract/layers.js";
assert.equal(pointer(0,0),null);
for (const body of ["male","female"]) for (const name of layers) for (const suffix of ["","-wear"])
  assert(existsSync(new URL("../client/art/people/"+body+"-"+name+suffix+".webp",import.meta.url)));
for(let degree=0;degree<360;degree++){
  const a=degree*Math.PI/180;
  const {row,vector:[x,y]}=pointer(100*Math.sin(a),100*Math.cos(a));
  assert.equal(row,Math.round(degree/45)%8);
  assert(Math.abs(Math.hypot(x,y)-1)<1e-9);
  const proj=Math.atan2(x-y,(x+y)/2);
  assert(Math.cos(proj-a)>1-1e-9);
}
let count=0;
for(let travel=0;travel<8;travel++) for(let facing=0;facing<8;facing++){
  const gait=new Gait(), a=travel*Math.PI/4;
  const {vector:[x,y]}=pointer(40*Math.sin(a),40*Math.cos(a));
  for(const running of [false,true]) for(let step=0;step<8;step++){
    const length=running?.42:.16;
    gait.advance(x*length,y*length,facing,running);
    assert.equal(gait.travel,travel);
    const phase=gait.phase;
    gait.advance(0,0,facing,running);
    assert.equal(gait.phase,phase);
    const motion={gait,moving:true,running,facing,now:step/9,frame:step,jab:-1,jabRow:facing};
    const base=selectLayers({...motion,armed:false});
    const gap=wrap(travel-facing);
    assert.equal(gait.reverse,gap>2&&gap<6);
    assert.equal(base.row,gap===2||gap===6?facing:gait.row);
    for(const [action,upper] of [[undefined,"layerready"],["pistolfire","layerflash"],["pistolreload","layerload"],["punch","layerjab"]]){
      const arm=selectLayers({...motion,action,armed:action!=="punch",jab:.2});
      assert.equal(arm.upper,upper);
      assert.equal(arm.face,facing);
      for(const prop of ["lower","row","leg","x","y"]) assert.equal(arm[prop],base[prop]);
      assert(arm.leg>=0&&arm.leg<8);
      count++;
    }
  }
}
console.log("Passed 360 pointer angles and "+count+" movement/action combinations");

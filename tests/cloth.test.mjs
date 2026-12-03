import test from 'node:test';
import assert from 'node:assert/strict';
import {Cloth} from '../src/engine/cloth.js';
import {DEFAULT,FABRICS,GARMENTS,BODY_PRESETS} from '../src/engine/design.js';
test('supported ring remains fixed under gravity and breeze',()=>{
  const cloth=new Cloth(DEFAULT,24,16);const pins=cloth.rest.slice(0,24*3);
  for(let i=0;i<180;i++)cloth.step(1/90,1);
  assert.deepEqual(cloth.positions.slice(0,24*3),pins);
  assert.ok(cloth.positions.every(Number.isFinite));
});
test('all templates and materials settle without divergence',()=>{
  for(const [garment,g] of Object.entries(GARMENTS))for(const [fabric,f] of Object.entries(FABRICS)){
    const cloth=new Cloth({...DEFAULT,...BODY_PRESETS[g.bodyType],bodyType:g.bodyType,fitChest:BODY_PRESETS[g.bodyType].chest,fitRibcage:BODY_PRESETS[g.bodyType].ribcage,fitWaist:BODY_PRESETS[g.bodyType].waist,fitHips:BODY_PRESETS[g.bodyType].hips,garment,fabric,length:g.length,flare:g.flare,ease:g.ease,weight:f.weight,stiffness:f.stiffness,stretch:f.stretch},24,16);
    for(let i=0;i<240;i++)cloth.step();
    assert.ok(cloth.positions.every(v=>Number.isFinite(v)&&Math.abs(v)<3),`${garment}/${fabric} stays bounded`);
    assert.ok(cloth.maxStretch()<1.6,`${garment}/${fabric} avoids explosive stretching`);
    for(let i=1;i<cloth.positions.length;i+=3)assert.ok(cloth.positions[i]>=.0349,'No floor penetration');
  }
});
test('parameter extremes remain finite after pause-sized time input',()=>{
  for(const stiffness of [0,100]){
    const cloth=new Cloth({...DEFAULT,weight:400,stretch:100,stiffness,ease:40,flare:100,body:120},24,16);
    for(let i=0;i<180;i++)cloth.step(10,1);
    assert.ok(cloth.positions.every(v=>Number.isFinite(v)&&Math.abs(v)<4));
  }
});

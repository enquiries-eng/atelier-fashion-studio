import test from 'node:test';
import assert from 'node:assert/strict';
import {humanPositions} from '../src/engine/human.js';
import {DEFAULT,BODY_PRESETS} from '../src/engine/design.js';
test('anatomical mesh keeps its back and width fixed when bust changes',()=>{
 const a=humanPositions({...DEFAULT,chest:84}),b=humanPositions({...DEFAULT,chest:110});let changed=0;
 for(let i=0;i<a.positions.length;i+=3){assert.equal(a.positions[i],b.positions[i]);assert.equal(a.positions[i+1],b.positions[i+1]);if(a.positions[i+2]<=0)assert.equal(a.positions[i+2],b.positions[i+2]);else if(b.positions[i+2]>a.positions[i+2])changed++;}
 assert.ok(changed>100);assert.ok(a.indices.length>60000);
});
test('male and female meshes stay finite across supported measurement extremes',()=>{
 for(const bodyType of ['women','men'])for(const height of [145,200]){const p=humanPositions({...DEFAULT,...BODY_PRESETS[bodyType],bodyType,height,inseam:Math.min(80,Math.floor(height*.52)),waist:110,hips:130}).positions;assert.ok(p.every(v=>Number.isFinite(v)&&Math.abs(v)<3));}
});

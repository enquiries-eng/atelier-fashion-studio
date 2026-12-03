import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT,normaliseDesign} from '../src/engine/design.js';
import {bodyProfile,bodySection,ellipseRadius,bodyPoint,projectOutsideSection} from '../src/engine/body.js';
import {Cloth} from '../src/engine/cloth.js';
test('independent waist and hip measurements change the intended sections',()=>{
  const a=bodyProfile(DEFAULT),b=bodyProfile({...DEFAULT,waist:100,hips:125});
  assert.ok(bodySection(b.waistY,b).rx>bodySection(a.waistY,a).rx);
  assert.ok(bodySection(b.hipY,b).rx>bodySection(a.hipY,a).rx);
  assert.equal(bodySection(b.chestY,b).rx,bodySection(a.chestY,a).rx);
});
test('inside-leg length moves the crotch while overall height is retained',()=>{
  const a=bodyProfile(DEFAULT),b=bodyProfile({...DEFAULT,inseam:86});
  assert.ok(Math.abs(b.crotch-a.crotch-.06)<1e-10);assert.equal(a.height,b.height);
});
test('a changed body preserves the garment rest cut until explicitly refitted',()=>{
  const a=new Cloth(DEFAULT,24,16),b=new Cloth({...DEFAULT,chest:120,waist:110,hips:135},24,16);
  assert.deepEqual(a.rest,b.rest);
  for(let i=0;i<180;i++)b.step();
  assert.ok(b.positions.every(v=>Number.isFinite(v)&&Math.abs(v)<4));
  assert.notDeepEqual(a.positions,b.positions);
  const refit=new Cloth({...DEFAULT,fitChest:120,fitWaist:110,fitHips:135},24,16);
  assert.notDeepEqual(a.rest,refit.rest);
});
test('elliptical circumference targets remain accurate',()=>{
  const a=ellipseRadius(100,.74),b=a*.74;
  let circumference=0,px=0,pz=b;
  for(let i=1;i<=2000;i++){const t=i/2000*Math.PI*2,x=Math.sin(t)*a,z=Math.cos(t)*b;circumference+=Math.hypot(x-px,z-pz);px=x;pz=z;}
  assert.ok(Math.abs(circumference-1)<.0001);
});
test('height and leg controls reject implausible extreme combinations',()=>{
  const d=normaliseDesign({...DEFAULT,height:145,inseam:100});assert.equal(d.inseam,75);
  assert.ok(bodyProfile(d).waistY<bodyProfile(d).shoulderY);
});

test('bust projection changes the front without widening the frame or moving the back',()=>{
  const small=bodyProfile({...DEFAULT,chest:84}),large=bodyProfile({...DEFAULT,chest:110});
  for(let i=0;i<=128;i++){
    const theta=i/128*Math.PI*2,a=bodyPoint(small.chestY,theta,small),b=bodyPoint(large.chestY,theta,large);
    assert.equal(a.x,b.x);
    if(Math.cos(theta)<=1e-12)assert.ok(Math.abs(a.z-b.z)<1e-10);
  }
  assert.ok(bodyPoint(large.chestY,0,large).z>bodyPoint(small.chestY,0,small).z);
  assert.equal(small.shoulder,large.shoulder);
});
test('front-only bust surface retains the requested circumference',()=>{
  for(const chest of [78,92,110,140]){
    const body=bodyProfile({...DEFAULT,chest});let length=0,previous=bodyPoint(body.chestY,0,body);
    for(let i=1;i<=2048;i++){const p=bodyPoint(body.chestY,i/2048*Math.PI*2,body);length+=Math.hypot(p.x-previous.x,p.z-previous.z);previous=p;}
    assert.ok(Math.abs(length-chest/100)<.001,`bust ${chest} matches its surface`);
  }
});
test('cloth collision follows the anterior bust surface',()=>{
  const profile=bodyProfile({...DEFAULT,chest:110}),section=bodySection(profile.chestY,profile);
  const p=projectOutsideSection(0,.01,section,0);assert.ok(Math.abs(p.z-bodyPoint(profile.chestY,0,profile).z)<1e-8);
});

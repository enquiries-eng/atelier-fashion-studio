import test from 'node:test';
import assert from 'node:assert/strict';
import {traceSketch,describeShape,classifyShape,fitSketch} from '../src/engine/sketch.js';
import {DEFAULT,GARMENTS} from '../src/engine/design.js';

// Draws a polygon outline (dark pen on white paper) into RGBA pixels.
function sketch(points,{w=200,h=260,pen=1.6,gap=0}={}){
  const data=new Uint8ClampedArray(w*h*4).fill(255),pts=points.map(([x,y])=>[x*w,y*h]);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let d=Infinity;
    for(let i=0;i<pts.length-(gap?1:0);i++){const [ax,ay]=pts[i],[bx,by]=pts[(i+1)%pts.length],dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));d=Math.min(d,Math.hypot(x-ax-t*dx,y-ay-t*dy));}
    if(d<pen){const o=(y*w+x)*4;data[o]=data[o+1]=data[o+2]=30;}
  }
  return {width:w,height:h,data};
}
const SHAPES={
  aline:[[.4,.08],[.6,.08],[.58,.3],[.8,.92],[.2,.92],[.42,.3]],
  column:[[.4,.06],[.6,.06],[.585,.3],[.6,.94],[.4,.94],[.415,.3]],
  skirt:[[.35,.25],[.65,.25],[.85,.75],[.15,.75]],
  tshirt:[[.38,.15],[.45,.18],[.55,.18],[.62,.15],[.85,.28],[.78,.42],[.68,.37],[.68,.85],[.32,.85],[.32,.37],[.22,.42],[.15,.28]],
  trousers:[[.35,.08],[.65,.08],[.68,.92],[.53,.92],[.5,.4],[.47,.92],[.32,.92]]
};
test('flat sketches are recognised as the matching template',()=>{
  for(const [garment,points] of Object.entries(SHAPES))assert.equal(classifyShape(describeShape(traceSketch(sketch(points)))),garment,garment);
});
test('fitting gives a flared dress more flare than a column and stays in range',()=>{
  const fit=id=>fitSketch(describeShape(traceSketch(sketch(SHAPES[id]))),DEFAULT,id).design;
  const a=fit('aline'),c=fit('column');
  assert.ok(a.flare>c.flare,`A-line ${a.flare} vs column ${c.flare}`);
  for(const d of [a,c])assert.ok(d.length>=GARMENTS[d.garment].minLength&&d.length<=GARMENTS[d.garment].maxLength);
});
test('trouser sketches switch to the model that offers trousers',()=>{
  const r=fitSketch(describeShape(traceSketch(sketch(SHAPES.trousers))),DEFAULT);
  assert.equal(r.design.garment,'trousers');assert.equal(r.design.bodyType,'men');assert.ok(r.switchedBody);
});
test('blank pages and open outlines give helpful errors',()=>{
  assert.throws(()=>traceSketch({width:50,height:50,data:new Uint8ClampedArray(50*50*4).fill(255)}),/No drawing/);
  assert.throws(()=>traceSketch(sketch([[.2,.1],[.2,.9],[.8,.9],[.8,.1]],{gap:1})),/closed outline/);
});
test('small gaps in a pen outline are bridged',()=>{
  const pts=SHAPES.column,img=sketch(pts);
  for(let y=120;y<126;y++)for(let x=0;x<200;x++){const o=(y*200+x)*4;img.data[o]=img.data[o+1]=img.data[o+2]=255;}
  assert.equal(classifyShape(describeShape(traceSketch(img))),'column');
});

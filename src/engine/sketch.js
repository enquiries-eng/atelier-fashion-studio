import {Cloth} from './cloth.js';
import {GARMENTS,BODY_PRESETS,normaliseDesign} from './design.js';

// Sketch tracing for flat garment drawings (dark lines on plain paper).
// It reads the outer outline only, picks the closest supported template and fits
// length and flare by comparing silhouettes. It does not read seams, construction
// details or pattern pieces, and it cannot interpret a garment drawn on a figure.

export const SAMPLES = 40;

function luminance(data,count){
  const L=new Uint8Array(count);
  for(let i=0;i<count;i++){const o=i*4,a=data[o+3]/255;L[i]=Math.round((data[o]*.299+data[o+1]*.587+data[o+2]*.114)*a+255*(1-a));}
  return L;
}
function otsu(L){
  const hist=new Float64Array(256);for(const v of L)hist[v]++;
  let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
  let wB=0,sumB=0,best=0,threshold=128;
  for(let t=0;t<256;t++){wB+=hist[t];if(!wB)continue;const wF=L.length-wB;if(!wF)break;sumB+=t*hist[t];const mB=sumB/wB,mF=(sum-sumB)/wF,between=wB*wF*(mB-mF)**2;if(between>best){best=between;threshold=t;}}
  return threshold;
}
function dilate(mask,w,h,r){
  if(!r)return mask;
  const tmp=new Uint8Array(mask.length),out=new Uint8Array(mask.length);
  for(let y=0;y<h;y++){let run=-1e9;for(let x=0;x<w;x++){if(mask[y*w+x])run=x;if(x-run<=r)tmp[y*w+x]=1;}run=1e9;for(let x=w-1;x>=0;x--){if(mask[y*w+x])run=x;if(run-x<=r)tmp[y*w+x]=1;}}
  for(let x=0;x<w;x++){let run=-1e9;for(let y=0;y<h;y++){if(tmp[y*w+x])run=y;if(y-run<=r)out[y*w+x]=1;}run=1e9;for(let y=h-1;y>=0;y--){if(tmp[y*w+x])run=y;if(run-y<=r)out[y*w+x]=1;}}
  return out;
}
function flood(blocked,w,h,seeds){
  const seen=new Uint8Array(blocked.length),stack=[];
  for(const i of seeds)if(!blocked[i]&&!seen[i]){seen[i]=1;stack.push(i);}
  while(stack.length){const i=stack.pop(),x=i%w,y=(i-x)/w;
    for(const j of [x>0?i-1:-1,x<w-1?i+1:-1,y>0?i-w:-1,y<h-1?i+w:-1])if(j>=0&&!blocked[j]&&!seen[j]){seen[j]=1;stack.push(j);}}
  return seen;
}

// Returns the filled garment silhouette and its rows, or throws a friendly error.
export function traceSketch({width:w,height:h,data}){
  if(!w||!h||w*h>600_000)throw new Error('Choose a smaller image.');
  const count=w*h,L=luminance(data,count),border=[];
  for(let x=0;x<w;x++)border.push(x,(h-1)*w+x);for(let y=0;y<h;y++)border.push(y*w,y*w+w-1);
  const sorted=border.map(i=>L[i]).sort((a,b)=>a-b),paper=sorted[Math.floor(sorted.length/2)];
  const cut=Math.min(otsu(L),paper-30);
  if(cut<20)throw new Error('The image is too dark. Photograph the sketch on white paper in good light.');
  const ink=new Uint8Array(count);let inked=0;for(let i=0;i<count;i++)if(L[i]<=cut){ink[i]=1;inked++;}
  if(inked<count*.002)throw new Error('No drawing found. Use dark lines on plain paper.');
  if(inked>count*.6)throw new Error('The image is mostly dark. Use a flat sketch on plain paper.');
  for(const r of [1,3,5,8]){
    const walls=dilate(ink,w,h,r),outside=flood(walls,w,h,border);
    // Largest closed region that the outside cannot reach is the garment.
    const label=new Int32Array(count).fill(-1);let best=null;
    for(let i=0;i<count;i++)if(!outside[i]&&label[i]<0){
      const stack=[i];label[i]=i;let area=0,interior=0,top=h,bottom=0,left=w,right=0;
      while(stack.length){const j=stack.pop(),x=j%w,y=(j-x)/w;area++;if(!walls[j])interior++;if(y<top)top=y;if(y>bottom)bottom=y;if(x<left)left=x;if(x>right)right=x;
        for(const k of [x>0?j-1:-1,x<w-1?j+1:-1,y>0?j-w:-1,y<h-1?j+w:-1])if(k>=0&&!outside[k]&&label[k]<0){label[k]=i;stack.push(k);}}
      if(!best||area>best.area)best={id:i,area,interior,top,bottom,left,right};
    }
    if(!best)continue;
    const boxArea=(best.bottom-best.top+1)*(best.right-best.left+1);
    if(best.area<count*.015||best.area/boxArea<.28||best.interior<best.area*.5)continue;
    const mask=new Uint8Array(count);for(let i=0;i<count;i++)if(label[i]===best.id)mask[i]=1;
    const rows=[];
    for(let y=best.top;y<=best.bottom;y++){
      const runs=[];let start=-1;
      for(let x=best.left;x<=best.right+1;x++){const on=x<=best.right&&mask[y*w+x];if(on&&start<0)start=x;if(!on&&start>=0){runs.push([start,x-1]);start=-1;}}
      rows.push(runs);
    }
    return {width:w,height:h,mask,rows,top:best.top,bottom:best.bottom,left:best.left,right:best.right,pad:r};
  }
  throw new Error('Could not find a closed outline. Close any gaps in the outline and draw the garment on its own.');
}

// Normalised width profile (width ÷ height) at SAMPLES heights, plus shape features.
export function describeShape(trace){
  // Ignore thin pen-only rows (straps, hanger loops, stray lines) above and below the body.
  const fill=trace.rows.map(runs=>runs.reduce((t,[a,b])=>t+b-a+1,0)),maxFill=Math.max(...fill);
  let first=0,last=fill.length-1;while(first<last&&fill[first]<maxFill*.15)first++;while(last>first&&fill[last]<maxFill*.15)last--;
  const rows=trace.rows.slice(first,last+1),H=rows.length,rowWidth=runs=>runs.length?Math.max(1,runs.at(-1)[1]-runs[0][0]+1-trace.pad*2):0;
  const widths=[];
  for(let i=0;i<SAMPLES;i++){
    const centre=Math.min(H-1,Math.floor((i+.5)/SAMPLES*H)),vals=[];
    for(let d=-1;d<=1;d++){const r=rows[Math.max(0,Math.min(H-1,centre+d))];vals.push(rowWidth(r));}
    widths.push(vals.sort((a,b)=>a-b)[1]/H);
  }
  const at=(a,b)=>{const s=widths.slice(Math.floor(a*SAMPLES),Math.max(Math.floor(a*SAMPLES)+1,Math.ceil(b*SAMPLES)));return s.reduce((x,y)=>x+y,0)/s.length;};
  const wMax=Math.max(...widths),topBand=widths.slice(0,Math.ceil(SAMPLES*.4)),wTop=Math.max(...topBand);
  const upper=widths.slice(0,Math.ceil(SAMPLES*.6));let tMin=0;upper.forEach((v,i)=>{if(v<upper[tMin])tMin=i;});
  const waistBand=widths.slice(Math.floor(SAMPLES*.08),Math.ceil(SAMPLES*.5)),wWaist=Math.min(...waistBand);
  let legRows=0,legTotal=0;
  for(let y=Math.floor(H*.62);y<Math.floor(H*.95);y++){
    legTotal++;const runs=rows[y].filter(([a,b])=>b-a+1>=wMax*H*.05);
    if(runs.length>=2&&runs[1][0]-runs[0][1]>=Math.max(2,wMax*H*.025))legRows++;
  }
  return {widths,aspect:1/wMax,wMax,wTop,wMid:at(.58,.72),wHem:at(.9,1),wWaist,tMin:(tMin+.5)/SAMPLES,legs:legTotal?legRows/legTotal:0};
}

export function classifyShape(f){
  if(f.legs>.55)return 'trousers';
  if(f.wTop>f.wMid*1.28&&f.wTop>f.wHem*1.12)return 'tshirt';
  if((f.tMin<.14&&f.aspect<1.7)||f.aspect<1.2)return 'skirt';
  if(f.wHem>.7&&f.wHem/f.wWaist>2.6)return 'ballgown';
  return f.wHem/f.wWaist>1.4?'aline':'column';
}

// Front silhouette of the unsettled garment mesh, in the same units as describeShape.
export function garmentProfile(design){
  const cloth=new Cloth(design,32,24),p=cloth.rest;
  let minY=Infinity,maxY=-Infinity;for(let i=1;i<p.length;i+=3){minY=Math.min(minY,p[i]);maxY=Math.max(maxY,p[i]);}
  const H=maxY-minY,lo=new Float64Array(SAMPLES).fill(Infinity),hi=new Float64Array(SAMPLES).fill(-Infinity);
  const add=(x,y)=>{const b=Math.min(SAMPLES-1,Math.max(0,Math.floor((maxY-y)/H*SAMPLES)));if(x<lo[b])lo[b]=x;if(x>hi[b])hi[b]=x;};
  for(const {start,rows,columns} of cloth.tubes)for(let r=0;r<=rows;r++)for(let c=0;c<columns;c++){
    const a=(start+r*columns+c)*3;add(p[a],p[a+1]);
    if(r<rows){const b=a+columns*3;for(let s=1;s<6;s++){const t=s/6;add(p[a]+(p[b]-p[a])*t,p[a+1]+(p[b+1]-p[a+1])*t);}}
  }
  const widths=[];for(let i=0;i<SAMPLES;i++)widths.push(hi[i]>lo[i]?(hi[i]-lo[i])/H:NaN);
  for(let i=0;i<SAMPLES;i++)if(Number.isNaN(widths[i])){let a=i-1,b=i+1;while(a>=0&&Number.isNaN(widths[a]))a--;while(b<SAMPLES&&Number.isNaN(widths[b]))b++;widths[i]=a<0?widths[b]:b>=SAMPLES?widths[a]:(widths[a]+widths[b])/2;}
  return widths;
}

// Shape match that ignores overall stretch: fashion drawings are rarely to scale, so
// length is read from where the outline changes (bust, waist, hip, flare) and the
// drawing's overall proportions only nudge the result.
const score=(sketch,model)=>{
  let sm=0,mm=0,ss=0;for(let i=0;i<SAMPLES;i++){sm+=sketch[i]*model[i];mm+=model[i]*model[i];ss+=sketch[i]*sketch[i];}
  const k=sm/mm;let e=0;for(let i=0;i<SAMPLES;i++)e+=(sketch[i]-k*model[i])**2;
  return e/ss+.03*Math.log(k)**2;
};

// Chooses template, length and flare for the current body (switching model when the
// template is only offered on the other one).
export function fitSketch(shape,current,garment=classifyShape(shape)){
  const g=GARMENTS[garment];
  let base=normaliseDesign(current);
  if(base.bodyType!==g.bodyType){const {name,...m}=BODY_PRESETS[g.bodyType];base={...base,...m,bodyType:g.bodyType,fitChest:m.chest,fitRibcage:m.ribcage,fitWaist:m.waist,fitHips:m.hips};}
  base={...base,garment,ease:g.ease};
  const span=g.maxLength-g.minLength,trial=(length,flare)=>({length,flare,s:score(shape.widths,garmentProfile({...base,length,flare}))+.01*((length-g.length)/span)**2});
  let best=trial(g.length,g.flare);
  for(let length=g.minLength;length<=g.maxLength;length+=6)for(let flare=0;flare<=100;flare+=20){const t=trial(length,flare);if(t.s<best.s)best=t;}
  const coarse={...best};
  for(let length=Math.max(g.minLength,coarse.length-6);length<=Math.min(g.maxLength,coarse.length+6);length+=2)for(let flare=Math.max(0,coarse.flare-20);flare<=Math.min(100,coarse.flare+20);flare+=5){const t=trial(length,flare);if(t.s<best.s)best=t;}
  return {design:normaliseDesign({...base,length:best.length,flare:best.flare}),garment,score:best.s,switchedBody:base.bodyType!==normaliseDesign(current).bodyType};
}

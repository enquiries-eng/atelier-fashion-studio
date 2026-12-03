import {tailoredPattern} from './garment-patterns.js';
import { normaliseDesign } from './design.js';
import {bodyProfile,bodySection,legSection,sectionPoint,projectOutsideSection} from './body.js';

// Small position-based cloth demonstrator. Parameters are relative and uncalibrated.
// It does not implement self-collision, cutting/sewing, measured textile calibration,
// pressure analysis, or production pattern reconstruction.
export class Cloth {
  constructor(design, columns=48, rows=30) {
    this.design = normaliseDesign(design);
    this.columns=columns; this.rows=rows; this.count=columns*(rows+1);
    this.positions=new Float32Array(this.count*3);
    this.previous=new Float32Array(this.count*3);
    this.rest=new Float32Array(this.count*3);
    this.pinned=new Uint8Array(this.count);
    this.constraints=[]; this.time=0; this.ticks=0;
    const d=this.design;
    this.body=bodyProfile(d);this.fitBody=bodyProfile(d,true);
    if(['tshirt','trousers'].includes(d.garment)){this.setPattern(tailoredPattern(d,this.body,this.fitBody,columns));return;}
    const top=this.body.garmentTop,fit=this.fitBody;
    if(d.garment==='ballgown'){this.buildGown(top,fit,columns===48?72:columns,rows);return;}
    this.tubes=[{start:0,rows,columns}];
    for(let row=0;row<=rows;row++) {
      const t=row/rows, y=top-t*d.length/100;
      let radius;
      const section=bodySection(y,fit);
      if(y>=fit.hipY && section)radius=section.rx+.012+d.ease/1800;
      else radius=fit.hips+.012+d.ease/1300+d.flare/100*Math.max(0,fit.hipY-y)*.38;
      const depth=section&&y>=fit.hipY?section.rz+.012+d.ease/1800:radius*.74;
      for(let col=0;col<columns;col++) {
        const theta=col/columns*Math.PI*2;
        const pleat=Math.sin(theta*12)*(.002+t*t*.009);
        const idx=(row*columns+col)*3;
        const point=section&&y>=fit.hipY?sectionPoint(section,theta,.012+d.ease/1800+pleat):{x:Math.sin(theta)*(radius+pleat),z:Math.cos(theta)*(depth+pleat)};
        this.positions[idx]=point.x;
        this.positions[idx+1]=y;
        this.positions[idx+2]=point.z;
        if(row===0) this.pinned[row*columns+col]=1;
      }
    }
    this.finish(top,columns);
  }
  // Ball gown: boned bodice held to the body down to the waist, then a full skirt
  // over an invisible petticoat that keeps its bell shape while the fabric folds.
  buildGown(top,fit,columns,rows){
    const d=this.design,waistY=fit.waistY,hem=Math.max(.045,top-d.length/100);
    const bodiceRows=Math.max(4,Math.round(rows*(top-waistY)/(top-hem))),skirtRows=rows;
    rows=bodiceRows+skirtRows;this.columns=columns;this.rows=rows;this.count=columns*(rows+1);
    this.positions=new Float32Array(this.count*3);this.pinned=new Uint8Array(this.count);this.tubes=[{start:0,rows,columns}];
    const waist=bodySection(waistY,fit),volume=.1+d.flare/100*.5,base=(waist?.rx||fit.waist)+.012+d.ease/2500;
    const bell=u=>Math.pow(Math.sin(Math.min(1,Math.max(0,u))*Math.PI/2),.85);
    this.gown={waistY,hem,radius:y=>base+volume*bell((waistY-y)/(waistY-hem))};
    for(let row=0;row<=rows;row++){
      const bodice=row<=bodiceRows,y=bodice?top-(top-waistY)*row/bodiceRows:waistY-(waistY-hem)*(row-bodiceRows)/skirtRows;
      const u=bodice?0:(row-bodiceRows)/skirtRows,section=bodySection(y,fit),r=this.gown.radius(y);
      for(let col=0;col<columns;col++){
        const theta=col/columns*Math.PI*2,fold=Math.sin(theta*14)*(.004+u*.034),idx=(row*columns+col)*3;
        const point=bodice&&section?sectionPoint(section,theta,.006+d.ease/3000):{x:Math.sin(theta)*(r+fold),z:Math.cos(theta)*(r*.94+fold)};
        this.positions[idx]=point.x;this.positions[idx+1]=y;this.positions[idx+2]=point.z;
        if(bodice)this.pinned[row*columns+col]=1;
      }
    }
    this.finish(top,columns,true);
  }
  finish(top,columns,keepPins=false){
    const rows=this.rows;
    this.previous=this.positions.slice();this.rest=this.positions.slice();
    this.support=this.positions.slice();
    const supportSection=keepPins?null:bodySection(top,this.body);
    if(supportSection)for(let c=0;c<columns;c++){
      const k=c*3,point=projectOutsideSection(this.support[k],this.support[k+2],supportSection);
      this.support[k]=point.x;this.support[k+2]=point.z;
    }
    const add=(a,b,kind)=>{
      let dist=0; for(let k=0;k<3;k++)dist+=(this.rest[a*3+k]-this.rest[b*3+k])**2;
      this.constraints.push({a,b,length:Math.sqrt(dist),kind,lambda:0});
    };
    for(let row=0;row<=rows;row++)for(let col=0;col<columns;col++) {
      const a=row*columns+col, next=row*columns+(col+1)%columns;
      add(a,next,0); add(a,row*columns+(col+2)%columns,2);
      if(row<rows) {add(a,a+columns,0);add(a,next+columns,1);add(next,a+columns,1);}
      if(row<rows-1) add(a,a+columns*2,2);
    }
  }
  setPattern(pattern){
    for(let i=0;i<pattern.positions.length;i+=3){const section=pattern.regions[i/3]?null:bodySection(pattern.positions[i+1],this.fitBody);if(section){const p=projectOutsideSection(pattern.positions[i],pattern.positions[i+2],section,.014);pattern.positions[i]=p.x;pattern.positions[i+2]=p.z;}}
    this.positions=new Float32Array(pattern.positions);this.previous=this.positions.slice();this.rest=this.positions.slice();this.support=this.positions.slice();
    this.count=this.positions.length/3;this.pinned=new Uint8Array(pattern.pins);this.pattern=pattern;this.tubes=pattern.tubes;
    const edges=new Map();
    const add=(a,b,kind)=>{let d=0;for(let k=0;k<3;k++)d+=(this.rest[a*3+k]-this.rest[b*3+k])**2;if(d>1e-10)this.constraints.push({a,b,length:Math.sqrt(d),kind,lambda:0});};
    for(let i=0;i<pattern.triangles.length;i+=3){const t=pattern.triangles.slice(i,i+3);for(let e=0;e<3;e++){const a=t[e],b=t[(e+1)%3],other=t[(e+2)%3],key=Math.min(a,b)+':'+Math.max(a,b);if(edges.has(key))add(other,edges.get(key),2);else{edges.set(key,other);add(a,b,0);}}}
  }
  step(dt=1/90, breeze=0) {
    // Fixed step and capped external caller prevent tab-resume instability.
    dt=Math.min(1/60,Math.max(1/240,dt));
    const d=this.design,p=this.positions,prev=this.previous;
    const invMass=140/d.weight;
    const compliance=[.00000015+d.stretch/100*.000008,.000003+d.stretch/100*.000018,.000002+(1-d.stiffness/100)**3*.004];
    this.time+=dt; this.ticks++;
    for(let i=0;i<this.count;i++)if(!this.pinned[i]) {
      const k=i*3;
      for(let axis=0;axis<3;axis++) {
        const now=p[k+axis];
        let acc=axis===1 ? -9.81 : 0;
        if(axis===2) acc=breeze*(Math.sin(this.time*3+i*.025)*1.1+1.5)*invMass;
        p[k+axis]=now+(now-prev[k+axis])*.985+acc*dt*dt;
        prev[k+axis]=now;
      }
    }
    for(const c of this.constraints)c.lambda=0;
    for(let iteration=0;iteration<6;iteration++) {
      for(const c of this.constraints) {
        const a=c.a*3,b=c.b*3,wa=this.pinned[c.a]?0:invMass,wb=this.pinned[c.b]?0:invMass;
        if(wa+wb===0)continue;
        const x=p[a]-p[b], y=p[a+1]-p[b+1], z=p[a+2]-p[b+2];
        const len=Math.sqrt(x*x+y*y+z*z);
        if(len<1e-8)continue;
        const alpha=compliance[c.kind]/(dt*dt);
        const dl=(-(len-c.length)-alpha*c.lambda)/(wa+wb+alpha);
        c.lambda+=dl;
        const s=dl/len;
        p[a]+=wa*s*x;p[a+1]+=wa*s*y;p[a+2]+=wa*s*z;
        p[b]-=wb*s*x;p[b+1]-=wb*s*y;p[b+2]-=wb*s*z;
      }
      this.collide();
      for(let i=0;i<this.count;i++)if(this.pinned[i])for(let k=0;k<3;k++)p[i*3+k]=this.support[i*3+k];
    }
  }
  collide() {
    const p=this.positions;
    for(let i=0;i<this.count;i++) {
      if(this.pinned[i])continue;
      const k=i*3,y=p[k+1];
      const legRegion=this.pattern?.regions[i]||0;
      const section=legRegion?null:bodySection(y,this.body);
      if(section) {
        const point=projectOutsideSection(p[k],p[k+2],section);
        p[k]=point.x;p[k+2]=point.z;
      }
      // Lower-body capsule approximation. No cloth self-collision is claimed.
      const leg=legSection(y,this.body);
      if(leg)for(const side of (legRegion?[legRegion]:[-1,1])) {
        const cx=side*this.body.legSpread, rxLeg=leg.rx+.006;
        const dx=p[k]-cx, dz=p[k+2];
        const len=Math.sqrt((dx/rxLeg)**2+(dz/(leg.rz+.006))**2);
        if(len<1 && len>1e-6){p[k]=cx+dx/len;p[k+2]=dz/len;}
      }
      if(this.gown&&y<this.gown.waistY){
        const r=this.gown.radius(y)-.02,rz=r*.94,len=Math.hypot(p[k]/r,p[k+2]/rz);
        if(len<1&&len>1e-6){p[k]/=len;p[k+2]/=len;}
      }
      p[k+1]=Math.max(.035,p[k+1]);
    }
  }
  maxStretch() {
    let max=1;
    for(const c of this.constraints)if(c.kind===0) {
      let len=0;for(let k=0;k<3;k++)len+=(this.positions[c.a*3+k]-this.positions[c.b*3+k])**2;
      max=Math.max(max,Math.sqrt(len)/c.length);
    }
    return max;
  }
}

import {bodySection,sectionPoint,legSection} from './body.js';
// Supported preview meshes. These are not sewn production patterns.
export function tailoredPattern(design,body,fit,columns=48){
  const positions=[],triangles=[],uv=[],pins=[],regions=[],tubes=[];
  const addTube=(rows,point,pin,leg=0)=>{
    const start=positions.length/3;
    for(let r=0;r<=rows;r++)for(let c=0;c<columns;c++){
      const p=point(r/rows,c/columns*Math.PI*2);positions.push(p.x,p.y,p.z);uv.push(c/columns,r/rows);pins.push(pin(r,c)?1:0);regions.push(leg);
      if(r<rows){const a=start+r*columns+c,b=start+r*columns+(c+1)%columns,d=a+columns,e=b+columns;triangles.push(a,d,b,b,d,e);}
    }
    tubes.push({start,rows,columns});
    return start;
  };
  const ease=.015+design.ease/1400;
  if(design.garment==='tshirt'){
    const top=body.shoulderY-.07,hem=body.shoulderY-design.length/100;
    addTube(20,(t,a)=>{
      const y=top+(hem-top)*t,section=bodySection(y,fit)||{rx:fit.hips,rz:fit.hips*.74};
      // A relaxed shirt keeps some room at the waist and falls from the hips.
      section.rx=Math.max(section.rx,fit.chest*.90);section.rz=Math.max(section.rz,fit.chest*.70);
      const p=sectionPoint(section,a,ease+design.flare/100*t*.045);return {...p,y};
    },r=>r===0);
    addTube(6,(t,a)=>{
      const outer=bodySection(top,fit),rx=.058+(Math.max(outer.rx,fit.chest*.90)+ease-.058)*t,rz=.065+(Math.max(outer.rz,fit.chest*.70)+ease-.065)*t;
      const collar=body.height-.235-.018*Math.max(0,Math.cos(a));return {x:Math.sin(a)*rx,y:collar+(top-collar)*t,z:Math.cos(a)*rz};
    },r=>r===0||r===6);
    for(const side of [-1,1])addTube(9,(t,a)=>{
      const length=.225,centreX=side*(body.shoulder*.90+t*length*.40),centreY=body.shoulderY-.015-t*length*.916;
      const radius=(fit.chest*.23+.025+design.ease/2000)*(1-t*.10);
      return {x:centreX+Math.sin(a)*radius*.916,y:centreY+side*Math.sin(a)*radius*.40,z:Math.cos(a)*radius};
    },r=>r===0);
  }else{
    const top=body.waistY,low=body.crotch-.025,hem=Math.max(.055,top-design.length/100);
    addTube(10,(t,a)=>{const y=top+(low-top)*t,section=bodySection(y,fit)||{rx:fit.hips*.55,rz:fit.hips*.48};return {...sectionPoint(section,a,ease),y};},r=>r===0);
    for(const side of [-1,1])addTube(24,(t,a)=>{
      const upper=body.crotch+.075,y=upper+(hem-upper)*t,leg=legSection(Math.min(y,fit.crotch+.055),fit)||{rx:fit.thigh,rz:fit.thigh};
      const rx=Math.max(leg.rx,fit.thigh*(.62+design.flare/300))+ease*.70,rz=Math.max(leg.rz,fit.thigh*.69)+ease*.70;
      return {x:side*fit.legSpread+Math.sin(a)*rx,y,z:Math.cos(a)*rz};
    },r=>r===0,side);
  }
  return {positions,triangles,uv,pins,regions,tubes};
}

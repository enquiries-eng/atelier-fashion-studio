// Shared parametric body geometry in metres. These are reference shapes, not scans.
export function ellipseRadius(circumferenceCm,ratio=.72){
  const h=((1-ratio)/(1+ratio))**2;
  return circumferenceCm/100/(Math.PI*(1+ratio)*(1+3*h/(10+Math.sqrt(4-3*h))));
}

// Monotone cubic interpolation keeps contours smooth through measurement landmarks
// without flattening every landmark into a visible ring or overshooting its size.
export function profileValue(sections,y,column){
  if(y<=sections[0][0])return sections[0][column]||0;
  if(y>=sections.at(-1)[0])return sections.at(-1)[column]||0;
  const slope=i=>{
    const sec=j=>((sections[j+1][column]||0)-(sections[j][column]||0))/(sections[j+1][0]-sections[j][0]||1);
    if(i===0)return sec(0);if(i===sections.length-1)return sec(i-1);
    const a=sec(i-1),b=sec(i);if(a*b<=0)return 0;
    const ha=sections[i][0]-sections[i-1][0],hb=sections[i+1][0]-sections[i][0];
    return 3*(ha+hb)/((ha+2*hb)/a+(2*ha+hb)/b);
  };
  for(let i=1;i<sections.length;i++)if(y<=sections[i][0]){
    const a=sections[i-1],b=sections[i],h=b[0]-a[0],t=(y-a[0])/h;
    return (2*t**3-3*t*t+1)*(a[column]||0)+(t**3-2*t*t+t)*h*slope(i-1)+(-2*t**3+3*t*t)*(b[column]||0)+(t**3-t*t)*h*slope(i);
  }
}

// The breasts occupy only the anterior surface. x, the side boundary and every
// posterior point stay fixed when bust changes. A shallow centre valley blends
// the two rounded volumes into the ribcage instead of enlarging an entire ellipse.
export function bustShape(u){
  if(Math.abs(u)>=1)return 0;
  const lobes=Math.exp(-(((u-.43)/.34)**2))+Math.exp(-(((u+.43)/.34)**2));
  return (1-u*u)*(.30+.91*lobes);
}
function bustCircumference(rx,rz,projection){
  let length=0,px=0,pz=rz+projection*bustShape(0);
  for(let i=1;i<=192;i++){
    const a=i/192*Math.PI*2,s=Math.sin(a),c=Math.cos(a),x=rx*s,z=rz*c+(c>0?projection*bustShape(s):0);
    length+=Math.hypot(x-px,z-pz);px=x;pz=z;
  }
  return length;
}
function bustProjection(target,rx,rz){
  if(target<=bustCircumference(rx,rz,0))return 0;
  let low=0,high=.6;
  for(let i=0;i<25;i++){const mid=(low+high)/2;if(bustCircumference(rx,rz,mid)<target)low=mid;else high=mid;}
  return (low+high)/2;
}
export function bodyProfile(design,fitted=false){
  const height=design.height/100,crotch=design.inseam/100+.045;
  const shoulderY=height-.30;
  const waistY=Math.min(crotch+height*.16,shoulderY-height*.16),hipY=crotch+height*.065,chestY=Math.min(waistY+height*.09,shoulderY-.11);
  const male=design.bodyType==='men',ribcage=fitted?design.fitRibcage:design.ribcage;
  const bust=fitted?design.fitChest:design.chest;
  const chest=ellipseRadius(male?bust:ribcage,male?.78:.75);
  const waist=ellipseRadius(fitted?design.fitWaist:design.waist,.78),hips=ellipseRadius(fitted?design.fitHips:design.hips,.74);
  const shoulder=design.shoulders/200,depth=chest*(male?.78:.75);
  const sections=[
    [crotch-.025,hips*.52,hips*.48],
    [crotch+.035,hips*.90,hips*.70],
    [hipY,hips,hips*.74],
    [waistY,waist,waist*.78],
    [chestY-height*.055,chest*.95,depth*.96],
    [chestY,chest,depth],
    [shoulderY-.075,Math.max(chest*.98,shoulder*.82),depth*.91],
    [shoulderY-.025,shoulder*.96,depth*.72],
    [shoulderY+.005,shoulder*.90,depth*.60],
    [shoulderY+.042,shoulder*.52,.058],
    [height-.235,.044,.047],
    [height-.20,.043,.046]
  ].sort((a,b)=>a[0]-b[0]);
  const projection=male?0:bustProjection(bust/100,chest,depth);
  return {height,crotch,waistY,hipY,chestY,shoulderY,shoulder,chest,waist,hips,sections,projection,
    bustHalfHeight:Math.max(.04,Math.min(height*.07,(shoulderY-chestY)*.75)),
    legSpread:Math.max(.067,hips*.42),thigh:Math.max(.066,hips*.46),
    garmentTop:design.garment==='skirt'?waistY:shoulderY-.12};
}
export function bodySection(y,profile){
  const a=profile.sections;if(y<a[0][0]||y>a.at(-1)[0])return null;
  const t=Math.abs(y-profile.chestY)/profile.bustHalfHeight;
  const envelope=t<1?(1-t*t)**2:0;
  return {rx:profileValue(a,y,1),rz:profileValue(a,y,2),bust:profile.projection*envelope};
}
export function sectionPoint(section,theta,padding=0){
  const s=Math.sin(theta),c=Math.cos(theta);
  return {x:(section.rx+padding)*s,z:(section.rz+padding)*c+(c>0?(section.bust||0)*bustShape(s):0)};
}
export function bodyPoint(y,theta,profile,padding=0){
  const section=bodySection(y,profile);return section?sectionPoint(section,theta,padding):null;
}
// Project out of the same asymmetric surface rendered by the mannequin. The
// anterior projection moves forward; it never pushes through to the back.
export function projectOutsideSection(x,z,section,padding=.009){
  const rx=section.rx+padding,rz=section.rz+padding,u=x/rx;
  if(!section.bust||z<0){const radius=Math.hypot(x/rx,z/rz);return radius<1&&radius>1e-8?{x:x/radius,z:z/radius}:{x,z};}
  if(Math.abs(u)>=1)return {x,z};
  const depth=rz*Math.sqrt(1-u*u),front=depth+(section.bust||0)*bustShape(u);
  if(z>=front||z<=-depth)return {x,z};
  if(Math.abs(x)<1e-8)return {x,z:front};
  const ratio=z/Math.abs(x);let lo=0,hi=1;
  for(let i=0;i<14;i++){const v=(lo+hi)/2,boundary=rz*Math.sqrt(1-v*v)+section.bust*bustShape(v);if(boundary>ratio*rx*v)lo=v;else hi=v;}
  const px=rx*(lo+hi)/2;return {x:Math.sign(x)*px,z:ratio*px};
}
export function legSection(y,p){
  const ankle=.085,knee=p.crotch*.51;
  if(y<ankle||y>p.crotch+.055)return null;
  const sections=[[ankle,.030],[ankle+(knee-ankle)*.50,p.thigh*.65],[knee,p.thigh*.57],[knee+(p.crotch-knee)*.65,p.thigh*.94],[p.crotch+.055,p.thigh]];
  const radius=profileValue(sections,y,1);return {rx:radius,rz:radius*1.09};
}

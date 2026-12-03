import * as THREE from 'three';
import data from './human-data.json' with {type:'json'};
import {BODY_PRESETS,DEFAULT} from './design.js';
import {bodyProfile,bodySection,sectionPoint} from './body.js';
const decode=(value,Type)=>new Type(Uint8Array.from(atob(value),c=>c.charCodeAt(0)).buffer);
const indices=decode(data.indices,Uint16Array),regions=decode(data.regions,Uint8Array);
const models=Object.fromEntries(Object.entries(data.models).map(([key,m])=>[key,{...m,positions:Float32Array.from(decode(m.positions,Int16Array),v=>v/data.scale)}]));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
function mapY(y,model,body){
  const male=model===models.male,source=[0,.08,male?.51:.49,male?.84:.81,male?.94:.90,1.13,male?1.30:1.27,male?1.43:1.42,model.height-.235,model.height];
  const target=[0,.08,body.crotch*.51,body.crotch,body.hipY,body.waistY,body.chestY,body.shoulderY,body.height-.235,body.height];
  for(let i=1;i<source.length;i++)if(y<=source[i])return mix(target[i-1],target[i],(y-source[i-1])/(source[i]-source[i-1]));
  return body.height;
}
// Native anatomical details remain in the head, hands and limbs. Torso vertices
// follow the shared measurement surface, including the front-only bust shape.
export function humanPositions(design){
  const male=design.bodyType==='men',model=models[male?'male':'female'],source=model.positions,body=bodyProfile(design),reference=bodyProfile({...DEFAULT,...BODY_PRESETS[design.bodyType],bodyType:design.bodyType});
  const result=new Float32Array(source.length);
  for(let i=0;i<source.length/3;i++){
    const k=i*3,r=i*5,x=source[k],sy=source[k+1],z=source[k+2],arm=Math.min(1,(regions[r]+regions[r+1])/255),leg=Math.min(1,(regions[r+2]+regions[r+3])/255),head=regions[r+4]/255;
    let y=mapY(sy,model,body),px=x,pz=z;
    const section=bodySection(y,body),torso=(1-arm)*(1-leg)*(1-head)*smooth((sy-.79)/.12)*(1-smooth((sy-(model.height-.32))/.09));
    if(section&&torso>0){
      // A normalized angular cage avoids copying the old symmetric bust scaling.
      const theta=Math.atan2(x,z),p=sectionPoint(section,theta);
      px=mix(px,p.x,torso);pz=mix(pz,p.z,torso);
    }
    if(arm>0){
      const side=Math.sign(x)||1,expansion=Math.max(body.shoulder-reference.shoulder,(body.hips-reference.hips)*1.15,(body.chest-reference.chest)*.7);
      px=mix(px,x+side*expansion,arm);
      y=mix(y,body.shoulderY+(sy-(male?1.43:1.42))*body.height/model.height,arm);
    }
    if(leg>0){
      const side=Math.sign(x)||1,scale=body.thigh/reference.thigh;
      px=mix(px,side*body.legSpread+(x-side*reference.legSpread)*scale,leg);pz=mix(pz,z*scale,leg);
    }
    if(head>0){y=mix(y,body.height-(model.height-sy),head);px=mix(px,x,head);pz=mix(pz,z,head);}
    result[k]=px;result[k+1]=y;result[k+2]=pz;
  }
  return {positions:result,indices,body,model};
}
export function createHuman(design,material,{mannequin=false}={}){
  const {positions,indices,body,model}=humanPositions(design),group=new THREE.Group();
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setIndex(new THREE.BufferAttribute(indices,1));geometry.computeVertexNormals();
  if(mannequin){
    // Dress-form style figure: one matte surface, no painted features.
    const mesh=new THREE.Mesh(geometry,material);mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.smoothSoftware=true;group.add(mesh);return group;
  }
  const shorts=[],skin=[];for(let i=0;i<indices.length;i+=3){const tri=[indices[i],indices[i+1],indices[i+2]];const covered=tri.every(v=>regions[v*5]+regions[v*5+1]<40&&positions[v*3+1]<body.waistY-.025&&positions[v*3+1]>body.crotch-.12);(covered?shorts:skin).push(...tri);}
  geometry.setIndex(skin);const underwearGeometry=geometry.clone();underwearGeometry.setIndex(shorts);const underwear=new THREE.Mesh(underwearGeometry,new THREE.MeshStandardMaterial({color:'#66616c',roughness:.9}));underwear.userData.smoothSoftware=true;group.add(underwear);
  const mesh=new THREE.Mesh(geometry,material);mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.smoothSoftware=true;group.add(mesh);
  const sclera=new THREE.MeshStandardMaterial({color:'#eee9dc',roughness:.4}),iris=new THREE.MeshStandardMaterial({color:'#5b4837',roughness:.45}),pupil=new THREE.MeshStandardMaterial({color:'#171514',roughness:.3});
  const eye=(position,scale,mat)=>{const m=new THREE.Mesh(new THREE.SphereGeometry(1,20,14),mat);m.position.set(...position);m.scale.set(...scale);m.userData.smoothSoftware=true;group.add(m);return m;};
  for(const [x,oldY,z] of model.eyes){const y=body.height-(model.height-oldY);eye([x,y,z],[.0105,.0105,.0105],sclera);eye([x,y,z+.010],[.005,.005,.0015],iris);eye([x,y,z+.0115],[.0023,.0023,.0008],pupil);}
  // A close-cropped scalp layer keeps the facial mesh visible and works for both bodies.
  const hairIndices=[];
  for(let i=0;i<indices.length;i+=3){const tri=[indices[i],indices[i+1],indices[i+2]];if(tri.every(v=>{const y=positions[v*3+1],z=positions[v*3+2];return y>body.height-.045||(y>body.height-.15&&z<-.005);}))hairIndices.push(...tri);}
  const hairGeo=geometry.clone();hairGeo.setIndex(hairIndices);const hp=hairGeo.attributes.position;
  for(let i=0;i<hp.count;i++){const y=hp.getY(i);if(y>body.height-.22)hp.setXYZ(i,hp.getX(i)*1.025,y+.001,hp.getZ(i)*1.025);}
  hairGeo.computeVertexNormals();const hair=new THREE.Mesh(hairGeo,new THREE.MeshStandardMaterial({color:'#342c28',roughness:.95}));hair.userData.smoothSoftware=true;group.add(hair);
  return group;
}

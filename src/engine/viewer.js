import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Cloth } from './cloth.js';
import {createHuman} from './human.js';
import { FABRICS } from './design.js';
import { CanvasRenderer } from './canvas-renderer.js';

// Builds the drawn mesh from the simulated tubes. Each tube gets a duplicated seam
// column at centre back, and UVs measured in metres from the unstretched cloth, so a
// fabric photo can be shown at its real size: u runs around the body from centre
// front, v runs down the garment.
export function buildRenderMesh(cloth){
  const map=[],uv=[],indices=[],rest=cloth.rest;
  const dist=(a,b)=>Math.hypot(rest[a*3]-rest[b*3],rest[a*3+1]-rest[b*3+1],rest[a*3+2]-rest[b*3+2]);
  for(const {start,rows,columns} of cloth.tubes){
    const base=map.length,half=Math.floor(columns/2),down=new Float64Array(columns+1);
    for(let r=0;r<=rows;r++){
      const ids=[];for(let k=0;k<=columns;k++)ids.push(start+r*columns+(k+half)%columns);
      let around=0;const arc=[0];for(let k=1;k<=columns;k++){around+=dist(ids[k-1],ids[k]);arc.push(around);}
      const front=arc[columns-half];
      for(let k=0;k<=columns;k++){
        if(r)down[k]+=dist(ids[k],ids[k]-columns);
        map.push(ids[k]);uv.push(arc[k]-front,-down[k]);
        if(r<rows&&k<columns){const i=base+r*(columns+1)+k;indices.push(i,i+columns+1,i+1,i+1,i+columns+1,i+columns+2);}
      }
    }
  }
  return {map,uv,indices};
}

export class Viewer {
  constructor(container, design, onStatus) {
    this.container=container; this.onStatus=onStatus;this.running=true;this.breeze=false;this.wire=false;
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#e8e8e6');
    try{this.renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});}
    catch{this.renderer=new CanvasRenderer();this.onStatus=status=>onStatus('Compatibility view · '+status);}
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.7));
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.25;
    this.renderer.domElement.setAttribute('aria-label','Interactive 3D mannequin and garment. Drag to rotate or use the view buttons.');
    this.renderer.domElement.setAttribute('role','img');container.append(this.renderer.domElement);
    this.camera=new THREE.PerspectiveCamera(34,1,.05,30);
    this.camera.position.set(1.55,1.24,3.4);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    this.controls.target.set(0,.9,0);this.controls.enableDamping=true;this.controls.enablePan=false;
    this.controls.minDistance=2.25;this.controls.maxDistance=5;this.controls.minPolarAngle=.55;this.controls.maxPolarAngle=1.8;
    this.scene.add(new THREE.HemisphereLight(0xffffff,0x9b9eac,2.3));
    const key=new THREE.DirectionalLight(0xffffff,3.3);key.position.set(-2.5,4,3);key.castShadow=true;
    key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-2;key.shadow.camera.right=2;key.shadow.camera.top=2;key.shadow.camera.bottom=-2;
    key.shadow.bias=-.0005;key.shadow.normalBias=.015;this.scene.add(key);
    const rim=new THREE.DirectionalLight(0xd6dcff,2.1);rim.position.set(2,2,-3);this.scene.add(rim);
    const stage=new THREE.Mesh(new THREE.CylinderGeometry(.49,.52,.035,96),new THREE.MeshStandardMaterial({color:'#dededb',roughness:.85}));
    stage.position.y=-.018;stage.receiveShadow=true;this.scene.add(stage);
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.ShadowMaterial({opacity:.16}));
    floor.rotation.x=-Math.PI/2;floor.position.y=-.04;floor.receiveShadow=true;floor.userData.skipSoftware=true;this.scene.add(floor);
    const ring=new THREE.Mesh(new THREE.RingGeometry(.64,.642,96),new THREE.MeshBasicMaterial({color:'#cfcfcb',side:THREE.DoubleSide}));ring.rotation.x=-Math.PI/2;ring.position.y=-.035;this.scene.add(ring);
    this.avatarMaterial=new THREE.MeshStandardMaterial({color:'#e9e6e1',roughness:.55,metalness:0});
    this.clothMaterial=new THREE.MeshPhysicalMaterial({side:THREE.DoubleSide,roughness:.75,metalness:0,sheen:.8,sheenRoughness:.75});
    this.setDesign(design);
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(container);this.resize();
    this.last=0;this.accumulator=0;this.frames=0;
    this.renderer.setAnimationLoop((now)=>this.animate(now));
    this.renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();this.onStatus('Graphics paused — reload to recover');});
  }
  disposeObject(object){object.traverse(o=>{if(o.geometry)o.geometry.dispose();});this.scene.remove(object);}
  createAvatar(design) {
    if(this.avatar){this.avatar.traverse(o=>{if(o.material&&o.material!==this.avatarMaterial)o.material.dispose();});this.disposeObject(this.avatar);}
    this.avatar=createHuman(design,this.avatarMaterial,{mannequin:true});this.scene.add(this.avatar);
  }
  setDesign(design) {
    this.design={...design};this.createAvatar(design);
    this.controls.target.set(0,design.height/200,0);
    if(this.garment){this.garment.geometry.dispose();this.scene.remove(this.garment);}
    this.cloth=new Cloth(design);this.accumulator=0;
    const mesh=buildRenderMesh(this.cloth);this.map=mesh.map;
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(mesh.map.length*3),3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(mesh.uv,2));geometry.setIndex(mesh.indices);
    this.garment=new THREE.Mesh(geometry,this.clothMaterial);this.garment.castShadow=true;this.garment.receiveShadow=true;this.garment.frustumCulled=false;this.garment.visible=!this.bodyOnly;this.scene.add(this.garment);
    this.setAppearance(design);this.updateGeometry();this.onStatus('Settling fabric…');
  }
  // A photographed fabric: a square canvas whose width represents design.textureScale cm.
  setPhoto(photo){
    if(this.photo?.texture)this.photo.texture.dispose();
    this.photo=photo?{...photo,texture:null}:null;
    if(this.photo){
      const tex=new THREE.CanvasTexture(photo.canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.center.set(.5,.5);
      tex.anisotropy=this.renderer.capabilities?.getMaxAnisotropy?.()||1;this.photo.texture=tex;
    }
    if(this.design)this.setAppearance(this.design);
  }
  setAppearance(design) {
    this.design={...design};
    if(this.clothMaterial.map&&this.clothMaterial.map!==this.photo?.texture)this.clothMaterial.map.dispose();
    this.clothMaterial.map=null;
    const photo=design.texture&&this.photo?.id===design.texture?this.photo:null;
    this.clothMaterial.roughness=FABRICS[design.fabric].roughness;
    if(photo){
      const tex=photo.texture,wrap=design.textureMirror?THREE.MirroredRepeatWrapping:THREE.RepeatWrapping;
      if(tex.wrapS!==wrap){tex.wrapS=tex.wrapT=wrap;tex.needsUpdate=true;}
      tex.repeat.set(100/design.textureScale,100/design.textureScale);tex.rotation=design.textureAngle*Math.PI/180;
      this.clothMaterial.map=tex;this.clothMaterial.color.set('#ffffff');this.clothMaterial.sheenColor.set(photo.average||'#ffffff').multiplyScalar(.6);
    }else{
      this.clothMaterial.color.set(design.colour);this.clothMaterial.sheenColor.set(design.colour);
      if(design.pattern!=='solid'){
        const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,128,128);ctx.fillStyle='#8c8c8c';ctx.fillRect(0,0,32,128);
        if(design.pattern==='check'){ctx.fillStyle='#b4b4b4';ctx.fillRect(0,0,128,32);}
        // UVs are in metres, so this gives a repeat of roughly 10 cm.
        const tex=new THREE.CanvasTexture(c);tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(10,10);tex.colorSpace=THREE.SRGBColorSpace;
        this.clothMaterial.map=tex;
      }
    }
    this.clothMaterial.needsUpdate=true;
  }
  updateGeometry(){
    const positions=this.cloth.positions,map=this.map,arr=this.garment.geometry.attributes.position.array;
    for(let i=0;i<map.length;i++){const s=map[i]*3,d=i*3;arr[d]=positions[s];arr[d+1]=positions[s+1];arr[d+2]=positions[s+2];}
    this.garment.geometry.attributes.position.needsUpdate=true;this.garment.geometry.computeVertexNormals();
  }
  animate(now){
    const elapsed=Math.min((now-(this.last||now))/1000,.05);this.last=now;
    if(!document.hidden && this.running){
      this.accumulator=Math.min(this.accumulator+elapsed,.05);
      let steps=0;while(this.accumulator>=1/90 && steps<4){this.cloth.step(1/90,this.breeze?1:0);this.accumulator-=1/90;steps++;}
      if(steps)this.updateGeometry();
    }
    if(this.frames++%50===0)this.onStatus(!this.running?'Simulation paused':this.cloth.time<2?'Settling fabric…':this.breeze?'Breeze on · experimental':'Fabric settled · experimental');
    this.controls.update();this.renderer.render(this.scene,this.camera);
  }
  resize(){const {width,height}=this.container.getBoundingClientRect();if(!width||!height)return;this.camera.aspect=width/height;this.camera.updateProjectionMatrix();this.renderer.setSize(width,height);}
  view(name){const distance=3.75*this.design.height/176;const angle={front:0,side:Math.PI/2,back:Math.PI}[name]??.45;this.camera.position.set(Math.sin(angle)*distance,this.design.height/100*.65,Math.cos(angle)*distance);this.controls.target.set(0,this.design.height/200,0);this.controls.update();}
  zoom(amount){this.camera.position.sub(this.controls.target).multiplyScalar(amount).add(this.controls.target);this.controls.update();}
  showBodyOnly(enabled){this.bodyOnly=enabled;this.garment.visible=!enabled;}
  setWire(enabled){this.wire=enabled;this.clothMaterial.wireframe=enabled;}
  snapshot(){this.renderer.render(this.scene,this.camera);const canvas=document.createElement('canvas');canvas.width=380;canvas.height=440;const ctx=canvas.getContext('2d');ctx.fillStyle='#e8e8e6';ctx.fillRect(0,0,380,440);const src=this.renderer.domElement;const scale=Math.min(380/src.width,440/src.height),w=src.width*scale,h=src.height*scale;ctx.drawImage(src,(380-w)/2,(440-h)/2,w,h);return canvas.toDataURL('image/jpeg',.84);}
  png(){this.renderer.render(this.scene,this.camera);return this.renderer.domElement.toDataURL('image/png');}
}

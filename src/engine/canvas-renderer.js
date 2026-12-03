import * as THREE from 'three';

// CPU rendering fallback for WebViews and browsers without WebGL 2. It renders
// the same garment geometry and simulation; lighting is deliberately simplified.
export class CanvasRenderer {
  constructor(){
    this.domElement=document.createElement('canvas');this.ctx=this.domElement.getContext('2d');
    if(!this.ctx)throw new Error('Canvas rendering unavailable');
    this.shadowMap={};this.ratio=1;this.width=1;this.height=1;this.isSoftwareRenderer=true;
    this.mvp=new THREE.Matrix4();this.normal=new THREE.Matrix3();this.textureCache=new WeakMap();
  }
  setPixelRatio(){this.ratio=1;}
  setSize(w,h){this.width=w;this.height=h;this.domElement.width=Math.round(w);this.domElement.height=Math.round(h);this.domElement.style.width=w+'px';this.domElement.style.height=h+'px';}
  setAnimationLoop(fn){let last=0;const loop=t=>{requestAnimationFrame(loop);if(document.hidden||t-last<33)return;last=t;fn(t);};requestAnimationFrame(loop);}
  render(scene,camera){
    const ctx=this.ctx,w=this.width,h=this.height;
    const bg=ctx.createLinearGradient(0,0,w,h);bg.addColorStop(0,'#f1f3f6');bg.addColorStop(1,'#e4e9ef');ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
    scene.updateMatrixWorld();camera.updateMatrixWorld();camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const faces=[];
    scene.traverse(mesh=>{
      if(!mesh.isMesh||!mesh.visible||mesh.userData.skipSoftware)return;
      const g=mesh.geometry,position=g.attributes.position,normal=g.attributes.normal,uv=g.attributes.uv,mat=mesh.material;
      if(!position||!normal)return;
      this.mvp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
      const m=this.mvp.elements;this.normal.getNormalMatrix(mesh.matrixWorld);const n=this.normal.elements;
      const count=position.count,points=new Float32Array(count*4),p=position.array,norm=normal.array;
      for(let i=0;i<count;i++){
        const k=i*3,x=p[k],y=p[k+1],z=p[k+2],pw=m[3]*x+m[7]*y+m[11]*z+m[15],o=i*4;
        points[o]=(1+(m[0]*x+m[4]*y+m[8]*z+m[12])/pw)*w/2;
        points[o+1]=(1-(m[1]*x+m[5]*y+m[9]*z+m[13])/pw)*h/2;
        points[o+2]=pw>0?(m[2]*x+m[6]*y+m[10]*z+m[14])/pw:2;
        let nx=n[0]*norm[k]+n[3]*norm[k+1]+n[6]*norm[k+2],ny=n[1]*norm[k]+n[4]*norm[k+1]+n[7]*norm[k+2],nz=n[2]*norm[k]+n[5]*norm[k+1]+n[8]*norm[k+2];
        const len=Math.hypot(nx,ny,nz)||1;
        points[o+3]=Math.max(0,(-.45*nx+.75*ny+.58*nz)/len);
      }
      const colour=mat.color.clone().convertLinearToSRGB(),base=[colour.r*255,colour.g*255,colour.b*255],indices=g.index?.array;
      let pixels=null,tex=mat.map;
      if(tex?.image?.getContext){pixels=this.textureCache.get(tex);if(!pixels){pixels=tex.image.getContext('2d').getImageData(0,0,tex.image.width,tex.image.height);this.textureCache.set(tex,pixels);}}
      const total=indices?indices.length:count;
      for(let j=0;j<total;j+=3){
        const ia=indices?indices[j]:j,ib=indices?indices[j+1]:j+1,ic=indices?indices[j+2]:j+2;
        const a=ia*4,b=ib*4,c=ic*4;
        if(points[a+2]>1||points[b+2]>1||points[c+2]>1)continue;
        const ax=points[a],ay=points[a+1],bx=points[b],by=points[b+1],cx=points[c],cy=points[c+1];
        const cross=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
        if(mat.side!==THREE.DoubleSide&&cross>=0)continue;
        if(Math.max(ax,bx,cx)<0||Math.min(ax,bx,cx)>w||Math.max(ay,by,cy)<0||Math.min(ay,by,cy)>h)continue;
        let shade=.58+.42*(points[a+3]+points[b+3]+points[c+3])/3,tint=[1,1,1];
        if(pixels&&uv){
          let u=(uv.getX(ia)+uv.getX(ib)+uv.getX(ic))/3*tex.repeat.x,v=(uv.getY(ia)+uv.getY(ib)+uv.getY(ic))/3*tex.repeat.y;
          if(tex.rotation){const cos=Math.cos(tex.rotation),sin=Math.sin(tex.rotation);[u,v]=[u*cos-v*sin,u*sin+v*cos];}
          const wrap=x=>{const f=x-Math.floor(x);return tex.wrapS===THREE.MirroredRepeatWrapping&&Math.floor(x)%2?1-f:f;};
          const px=Math.min(pixels.width-1,Math.floor(wrap(u)*pixels.width)),py=Math.min(pixels.height-1,Math.floor((1-wrap(v))*pixels.height)),o=(py*pixels.width+px)*4;
          tint=[pixels.data[o]/255,pixels.data[o+1]/255,pixels.data[o+2]/255];
        }
        const fill=`rgb(${Math.round(base[0]*shade*tint[0])},${Math.round(base[1]*shade*tint[1])},${Math.round(base[2]*shade*tint[2])})`;
        let gradient=null;
        if(mesh.userData.smoothSoftware&&!mat.wireframe&&Math.abs(cross)>.01){
          const sa=.58+.42*points[a+3],sb=.58+.42*points[b+3],sc=.58+.42*points[c+3];
          const low=Math.min(sa,sb,sc),high=Math.max(sa,sb,sc);
          if(high-low>.008){
            const gx=((sb-sa)*(cy-ay)-(sc-sa)*(by-ay))/cross,gy=((bx-ax)*(sc-sa)-(cx-ax)*(sb-sa))/cross,g2=gx*gx+gy*gy;
            const colourAt=s=>`rgb(${Math.round(base[0]*s)},${Math.round(base[1]*s)},${Math.round(base[2]*s)})`;
            gradient=[ax+gx*(low-sa)/g2,ay+gy*(low-sa)/g2,ax+gx*(high-sa)/g2,ay+gy*(high-sa)/g2,colourAt(low),colourAt(high)];
          }
        }
        faces.push({ax,ay,bx,by,cx,cy,depth:(points[a+2]+points[b+2]+points[c+2])/3,fill,gradient,wire:mat.wireframe});
      }
    });
    faces.sort((a,b)=>b.depth-a.depth);
    for(const f of faces){ctx.beginPath();ctx.moveTo(f.ax,f.ay);ctx.lineTo(f.bx,f.by);ctx.lineTo(f.cx,f.cy);ctx.closePath();let fill=f.fill;if(f.gradient){const g=f.gradient;fill=ctx.createLinearGradient(g[0],g[1],g[2],g[3]);fill.addColorStop(0,g[4]);fill.addColorStop(1,g[5]);}ctx.fillStyle=fill;ctx.strokeStyle=fill;ctx.lineWidth=.6;if(!f.wire){ctx.fill();ctx.stroke();}else{ctx.strokeStyle='#80738f';ctx.lineWidth=.45;ctx.stroke();}}
  }
}

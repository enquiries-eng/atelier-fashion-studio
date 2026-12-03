// Device-only storage for fabric photos and the current sketch (IndexedDB, with an
// in-memory fallback when the browser blocks storage), plus image helpers.
const memory=new Map();let dbPromise=null;
function db(){
  if(!globalThis.indexedDB)return Promise.reject(new Error('IndexedDB unavailable'));
  dbPromise??=new Promise((resolve,reject)=>{const r=indexedDB.open('drape-studio',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  return dbPromise;
}
function request(mode,fn){return db().then(d=>new Promise((resolve,reject)=>{const tx=d.transaction('files',mode),r=fn(tx.objectStore('files'));tx.oncomplete=()=>resolve(r.result);tx.onerror=tx.onabort=()=>reject(tx.error);}));}
export async function getItem(key,fallback){try{return (await request('readonly',s=>s.get(key)))??fallback;}catch{return memory.has(key)?memory.get(key):fallback;}}
export async function setItem(key,value){memory.set(key,value);try{await request('readwrite',s=>s.put(value,key));return true;}catch{return false;}}

export function loadImage(source){
  return new Promise((resolve,reject)=>{
    const url=typeof source==='string'?source:URL.createObjectURL(source),img=new Image();
    img.onload=()=>{if(typeof source!=='string')URL.revokeObjectURL(url);resolve(img);};
    img.onerror=()=>{if(typeof source!=='string')URL.revokeObjectURL(url);reject(new Error('That image could not be opened. Try a JPEG or PNG.'));};
    img.src=url;
  });
}
// Centre square crop, used for fabric photos so width and height share one scale.
export function squareCanvas(img,size=512){
  const c=document.createElement('canvas');c.width=c.height=size;const side=Math.min(img.naturalWidth,img.naturalHeight);
  c.getContext('2d').drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,size,size);return c;
}
export function fitCanvas(img,max){
  const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return c;
}
export function averageColour(canvas){
  const s=document.createElement('canvas');s.width=s.height=8;const ctx=s.getContext('2d');ctx.drawImage(canvas,0,0,8,8);
  const d=ctx.getImageData(0,0,8,8).data;let r=0,g=0,b=0;for(let i=0;i<d.length;i+=4){r+=d[i];g+=d[i+1];b+=d[i+2];}
  const hex=v=>Math.round(v/64).toString(16).padStart(2,'0');return '#'+hex(r)+hex(g)+hex(b);
}

export const FABRICS = {
  cotton: { name: 'Cotton poplin', feel: 'Crisp & structured', weight: 140, stretch: 12, stiffness: 62, roughness: .76 },
  satin: { name: 'Fluid satin', feel: 'Soft & flowing', weight: 90, stretch: 18, stiffness: 16, roughness: .3 },
  linen: { name: 'Linen blend', feel: 'Relaxed & textured', weight: 190, stretch: 8, stiffness: 48, roughness: .92 },
  denim: { name: 'Light denim', feel: 'Firm & substantial', weight: 320, stretch: 6, stiffness: 90, roughness: .85 }
};
export const GARMENTS = {
  aline: { name: 'A-line dress', type: 'Bandeau · flared', bodyType:'women', minLength:40, maxLength:118, length: 98, flare: 65, ease: 12, top: 1.34 },
  column: { name: 'Column dress', type: 'Bandeau · straight', bodyType:'women', minLength:40, maxLength:118, length: 108, flare: 12, ease: 10, top: 1.34 },
  ballgown: { name: 'Ball gown', type: 'Strapless bodice · full skirt', bodyType:'women', minLength:90, maxLength:140, length: 128, flare: 62, ease: 6, top: 1.34 },
  skirt: { name: 'Midi skirt', type: 'Waist-supported · flared', bodyType:'women', minLength:40, maxLength:90, length: 70, flare: 75, ease: 16, top: 1.01 },
  tshirt: {name:'Crew-neck T-shirt',type:'Short sleeve · relaxed',bodyType:'men',length:66,flare:8,ease:18,minLength:45,maxLength:85},
  trousers: {name:'Straight trousers',type:'Full length · two legs',bodyType:'men',length:103,flare:10,ease:14,minLength:65,maxLength:118}
};
export const COLOURS = [
  ['Mulberry', '#72516d'], ['Sage', '#698477'], ['Ink', '#283952'], ['Clay', '#bd705c'], ['Ivory', '#e8dfcf'], ['Cobalt', '#4465b4']
];
export const BODY_PRESETS = {
  women:{name:'Women',height:176,chest:92,ribcage:78,waist:72,hips:98,inseam:80,shoulders:40},
  men:{name:'Men',height:178,chest:100,ribcage:88,waist:86,hips:100,inseam:82,shoulders:46}
};
export const DEFAULT = { garment:'aline', fabric:'cotton', colour:'#72516d', pattern:'solid', length:98, flare:65, ease:12, body:100, bodyType:'women',height:176,chest:92,ribcage:78,waist:72,hips:98,inseam:80,shoulders:40,fitChest:92,fitRibcage:78,fitWaist:72,fitHips:98,weight:140,stretch:12,stiffness:62,texture:'',textureScale:20,textureAngle:0,textureMirror:false };
export const LIMITS = { length:[40,140],flare:[0,100],ease:[0,40],body:[85,120],height:[145,200],chest:[70,140],ribcage:[60,115],waist:[55,135],hips:[75,150],inseam:[60,100],shoulders:[32,54],fitChest:[70,140],fitRibcage:[60,115],fitWaist:[55,135],fitHips:[75,150],weight:[60,400],stretch:[0,100],stiffness:[0,100],textureScale:[3,150],textureAngle:[0,180] };
export const FABRIC_ID=/^[a-z0-9-]{1,40}$/;
const IMAGE_URL=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export function validImage(value,max=500_000){return typeof value==='string' && value.length<max && IMAGE_URL.test(value) ? value : '';}
export function normaliseDesign(input = {}) {
  if(!input || typeof input !== 'object' || Array.isArray(input)) input={};
  const d = {...DEFAULT};
  if(Object.hasOwn(BODY_PRESETS,input.bodyType))d.bodyType=input.bodyType;
  if(Object.hasOwn(GARMENTS,input.garment)) d.garment = input.garment;
  if(Object.hasOwn(FABRICS,input.fabric)) d.fabric = input.fabric;
  if(typeof input.colour === 'string' && /^#[\da-f]{6}$/i.test(input.colour)) d.colour = input.colour;
  if(['solid','stripe','check'].includes(input.pattern)) d.pattern = input.pattern;
  if(typeof input.texture === 'string' && FABRIC_ID.test(input.texture)) d.texture = input.texture;
  if(typeof input.textureMirror === 'boolean') d.textureMirror = input.textureMirror;
  for(const [key,[min,max]] of Object.entries(LIMITS)) {
    const v = input[key];
    if(typeof v === 'number' && Number.isFinite(v)) d[key] = Math.max(min,Math.min(max,v));
  }
  if(GARMENTS[d.garment].bodyType!==d.bodyType){
    d.garment=d.bodyType==='men'?'tshirt':'aline';
    const g=GARMENTS[d.garment];d.length=g.length;d.flare=g.flare;d.ease=g.ease;
  }
  d.length=Math.max(GARMENTS[d.garment].minLength,Math.min(GARMENTS[d.garment].maxLength,d.length));
  if(typeof input.body==='number' && input.chest===undefined){
    for(const key of ['chest','waist','hips','shoulders'])d[key]=Math.round(DEFAULT[key]*d.body/100);
    d.fitChest=d.chest;d.fitWaist=d.waist;d.fitHips=d.hips;
  }
  d.inseam=Math.min(d.inseam,Math.floor(d.height*.52));
  if(d.bodyType==='women'){
    d.chest=Math.max(d.chest,d.ribcage);
    d.fitChest=Math.max(d.fitChest,d.fitRibcage);
  }
  return d;
}
export function encodeDesign(design) { return btoa(JSON.stringify(normaliseDesign(design))); }
export function decodeDesign(encoded) {
  if(typeof encoded !== 'string' || encoded.length>2500) throw new Error('Invalid design link');
  return normaliseDesign(JSON.parse(atob(encoded)));
}
export function parseCollection(text) {
  if(text.length > 9_000_000) throw new Error('Choose a collection smaller than 9 MB.');
  const data = JSON.parse(text);
  if(data.schema !== 1 || !Array.isArray(data.designs) || data.designs.length > 24) throw new Error('This is not a Drape Studio collection (maximum 24 designs).');
  if(data.designs.some(item=>!item || typeof item!=='object' || Array.isArray(item))) throw new Error('The collection contains an invalid design.');
  return data.designs.map((item,i)=>({
    id:globalThis.crypto?.randomUUID?.() || `import-${Date.now()}-${i}`,
    name:String(item.name || 'Imported design').slice(0,80),
    notes:String(item.notes || '').slice(0,1000),
    decision:['shortlist','revise','reject'].includes(item.decision)?item.decision:'shortlist',
    date:new Date().toISOString(),
    design:normaliseDesign(item.design),
    image:validImage(item.image),
    sketch:validImage(item.sketch,200_000)
  }));
}
// Photographed fabrics travel with an exported collection; each image is validated.
export function parseFabrics(text) {
  const data = JSON.parse(text);
  if(!Array.isArray(data.fabrics)) return [];
  return data.fabrics.slice(0,24).filter(f=>f && typeof f==='object' && FABRIC_ID.test(f.id) && validImage(f.image,1_500_000))
    .map(f=>({id:f.id,name:String(f.name||'Fabric photo').slice(0,60),image:f.image}));
}

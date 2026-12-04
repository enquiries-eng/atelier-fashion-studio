import {findSize,sizeSummary,HEIGHTS} from './sizes.js';

export const FABRIC_KINDS={
  cotton:{label:'Cotton poplin',engine:'cotton',drape:'crisp, light-to-medium weight woven cotton that holds its shape, forms soft angular folds and does not cling'},
  linen:{label:'Linen',engine:'linen',drape:'medium-weight linen with a dry hand, natural slubs and relaxed creasing; it falls straight and wrinkles slightly at bends'},
  satin:{label:'Silk satin',engine:'satin',drape:'fluid silk satin with a soft lustre; it pools and follows the body, with long liquid folds and bright highlights'},
  chiffon:{label:'Chiffon',engine:'satin',drape:'sheer, very light chiffon that floats and gathers in fine soft folds, slightly translucent where layered thinly'},
  jersey:{label:'Jersey knit',engine:'satin',drape:'soft stretch jersey knit that skims the body, stretches slightly across the bust and hips and drapes in rounded folds'},
  crepe:{label:'Crepe',engine:'cotton',drape:'matte medium-weight crepe with a fine grainy surface that hangs cleanly with gentle weight'},
  wool:{label:'Wool suiting',engine:'denim',drape:'medium-heavy wool suiting with structure; it hangs straight, holds pressed lines and forms few, broad folds'},
  denim:{label:'Denim',engine:'denim',drape:'stiff mid-weight denim twill that stands away from the body, with firm creases and visible twill texture'},
  velvet:{label:'Velvet',engine:'satin',drape:'heavy velvet with deep pile that catches light and shadow, falling in heavy rounded folds'}
};
// Marker colours for painting where fabrics B to E go on the sketch.
export const MARKERS=[{hex:'#9aa0a6',name:'grey'},{hex:'#e0399b',name:'pink'},{hex:'#1e8fe0',name:'blue'},{hex:'#f29a0c',name:'orange'},{hex:'#22a861',name:'green'}];
export const MAX_FABRICS=5;
export const letter=i=>String.fromCharCode(65+i);
export const VIEWS={
  front:'standing facing the camera, relaxed natural pose, arms slightly away from the body so the garment silhouette is clear',
  threequarter:'standing turned three-quarters to the camera, relaxed pose',
  side:'standing in full side profile facing left, arms relaxed',
  back:'standing with their back to the camera, head turned very slightly, so the back of the garment is fully visible',
  walking:'walking towards the camera mid-stride, natural movement in the fabric'
};
// Sketch slots: the angles a designer may draw.
export const SKETCH_VIEWS={front:'front view',back:'back view',threequarter:'three-quarter view',side:'side view'};
export const SKETCH_LABELS={front:'Front',back:'Back',threequarter:'Three-quarter',side:'Side'};
export const sketchFor=view=>view==='walking'?'front':view;
export const VIEW_LABELS={front:'Front',threequarter:'Three-quarter',side:'Side',back:'Back',walking:'Walking'};
export const SETTINGS={
  studio:'a seamless mid-grey photographic studio backdrop with soft, even fashion lighting',
  white:'a clean white cyclorama studio with bright, soft lighting',
  street:'a quiet city street in soft daylight, background gently out of focus',
  runway:'a fashion-show runway with spotlights and a softly blurred audience'
};
export const SETTING_LABELS={studio:'Grey studio',white:'White studio',street:'City street',runway:'Runway'};
export const COMPLEXIONS=['fair','light','medium','olive','tan','brown','deep brown'];
export const AGES=['early 20s','30s','40s','50s','60s'];
export const HAIR={
  women:['long dark','long blonde','shoulder-length auburn','short dark curly','sleek bob','box braids','short grey'],
  men:['short dark','short fair','curly dark','close-cropped','shaved','grey, neatly cut','long tied back']
};

// Builds the text instruction and the ordered list of reference images.
export function buildBrief(s){
  const size=findSize(s.bodyType,s.size),man=s.bodyType==='men',height=HEIGHTS[s.bodyType][s.height]||HEIGHTS[s.bodyType].regular;
  const images=[],lines=[];
  const fabrics=s.fabrics?.length?s.fabrics:[{name:'',use:'',kind:s.fabricKind,width:s.fabricWidth,colour:s.colour,colourName:s.colourName,image:s.fabric}];
  let markedRef='';
  const ref=img=>{images.push(img);return `Image ${images.length}`;};
  lines.push(`Create a photorealistic, full-length fashion photograph for a designer's fitting, 3:4 portrait, shot on a professional camera with natural skin texture and true-to-life colour.`);
  const model=`a ${man?'male':'female'} model in ${man?'his':'her'} ${s.age}, with ${s.complexion} skin and ${s.hair} hair`;
  if(s.modelRef){lines.push(`${ref(s.modelRef)} shows the model: keep exactly the same person — face, hair, skin tone and identity — but give them the body described below.`);}
  else lines.push(`The model is ${model}.`);
  lines.push(man
    ?`Body: a man who wears ${sizeSummary(size,'men')} — chest ${size.bust} cm, waist ${size.waist} cm, hips ${size.hips} cm, height ${height.cm} cm.`
    :`Body: a woman who wears ${sizeSummary(size,'women')} — bust ${size.bust} cm, waist ${size.waist} cm, hips ${size.hips} cm, height ${height.cm} cm.`);
  lines.push(`Show these proportions accurately and naturally; do not slim, idealise or exaggerate the figure.`);
  // One or more sketches of the same garment, each from a known angle.
  const sketches=s.sketches?.length?s.sketches:s.sketch?[{view:'front',image:s.sketch}]:[];
  const marks=s.markedSketches?.length?s.markedSketches:s.marked?[{view:sketches[0]?.view||'front',image:s.marked,used:fabrics.map((f,i)=>i>0&&f.marked?i:0).filter(Boolean)}]:[];
  const copyRule=`Reproduce the design exactly: silhouette, length, neckline, sleeves, closures, seams, pockets and every drawn detail, fitted to this body. Do not add details that are not in the sketch${sketches.length>1?'es':''} and do not copy the paper or pencil lines.`;
  if(sketches.length===1)lines.push(`${ref(sketches[0].image)} is the designer's flat sketch of the garment${sketches[0].view==='front'?'':`, seen from the ${SKETCH_VIEWS[sketches[0].view]}`}. ${copyRule}`);
  else if(sketches.length>1){
    const refs=sketches.map(x=>`${ref(x.image)} shows the ${SKETCH_VIEWS[x.view]}`);
    const match=sketches.find(x=>x.view===sketchFor(s.view))||sketches[0];
    lines.push(`The designer has drawn the same garment from ${sketches.length} angles: ${refs.join('; ')}. Together they are one design. ${copyRule} This photo is from the ${VIEW_LABELS[s.view]?.toLowerCase()||'front'}, so follow the ${SKETCH_VIEWS[match.view]} sketch most closely, and use the other sketches for details that wrap round or show at the edges.`);
  }
  for(const m of marks){
    const used=(m.used||[]).filter(i=>i>0&&fabrics[i]);if(!used.length)continue;
    markedRef=ref(m.image);
    const legend=used.map(i=>`${MARKERS[i].name} = fabric ${letter(i)}${fabrics[i].name?` (${fabrics[i].name})`:''}`).join(', ');
    lines.push(`${markedRef} is the ${sketches.length>1?`${SKETCH_VIEWS[m.view]} `:'same '}sketch with coloured markings showing where the fabrics change: ${legend}. Unmarked areas are fabric A. Follow these placements exactly, including small areas such as darts, panels, piping or facings. The markings themselves must not appear in the photo.`);
  }
  lines.push(`Garment: ${s.garmentText||s.spec?.garment||'the garment in the sketch'}.${s.notes?` Designer's notes: ${s.notes}.`:''}`);
  if(s.spec?.details?.length){
    lines.push(`Required design details, checked by the designer. Every one must be clearly and accurately visible wherever this camera angle shows that part of the garment, in the stated position and proportion:`);
    s.spec.details.forEach((d,i)=>lines.push(`  ${i+1}. ${d.part}: ${d.detail}`));
    lines.push(`Treat the sketch as a technical drawing to copy, not as inspiration. Do not simplify, merge or leave out any listed detail, and add nothing that is not listed or drawn.`);
  }
  if(s.fixes?.length)lines.push(`IMPORTANT: a previous attempt left out or changed these details. Make each one prominent and correct this time: ${s.fixes.join('; ')}.`);
  lines.push(...fabricLines(fabrics,ref,size,!!markedRef));
  lines.push(`Pose: ${VIEWS[s.view]||VIEWS.front}. Setting: ${SETTINGS[s.setting]||SETTINGS.studio}. Whole figure from head to feet in frame with simple shoes that suit the outfit.`);
  lines.push(`No text, no watermark, no logos, no extra people, no mannequin.`);
  return {text:lines.join('\n'),images,size,height};
}

function fabricLines(list,ref,size,marked){
  const multi=list.length>1,out=[];
  if(multi)out.push(`The garment uses ${list.length} different fabrics. Fabric A is the main fabric for every part not given to another fabric. Each fabric keeps its own colour, pattern and texture, and seams between fabrics look properly sewn.`);
  list.forEach((f,i)=>{
    const k=FABRIC_KINDS[f.kind]||FABRIC_KINDS.cotton,parts=[];
    if(multi)parts.push(`Fabric ${letter(i)}${f.name?` (${f.name})`:''}: used for ${i===0?`everything not given to another fabric${f.use?`, including ${f.use}`:''}`:(f.use||'the areas marked for it')}${marked&&i>0&&f.marked?`, marked in ${MARKERS[i].name}`:''}.`);
    if(f.image){
      const repeats=Math.max(1,Math.round(size.waist/Math.max(3,f.width||20)));
      parts.push(`${ref(f.image)} is a photo of ${multi?'this':'the actual'} fabric; the photographed area is ${f.width} cm wide. Copy its colour, print, weave and texture exactly and keep its real scale: the print should repeat about ${repeats} time${repeats===1?'':'s'} around the waist (${size.waist} cm). Follow the grain naturally over seams and folds.`);
    }else parts.push(`Colour: ${f.colourName||f.colour}.`);
    parts.push(`It is ${k.label.toLowerCase()}: ${k.drape}.`);
    out.push(parts.join(' '));
  });
  out.push(`Show realistic drape, gravity, folds and fit tension for ${multi?'each fabric':'this fabric'} on this exact body size.`);
  return out;
}

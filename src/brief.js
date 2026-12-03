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
export const VIEWS={
  front:'standing facing the camera, relaxed natural pose, arms slightly away from the body so the garment silhouette is clear',
  threequarter:'standing turned three-quarters to the camera, relaxed pose',
  side:'standing in full side profile facing left, arms relaxed',
  back:'standing with their back to the camera, head turned very slightly, so the back of the garment is fully visible',
  walking:'walking towards the camera mid-stride, natural movement in the fabric'
};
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
  const fabric=FABRIC_KINDS[s.fabricKind]||FABRIC_KINDS.cotton,images=[],lines=[];
  const ref=img=>{images.push(img);return `Image ${images.length}`;};
  lines.push(`Create a photorealistic, full-length fashion photograph for a designer's fitting, 3:4 portrait, shot on a professional camera with natural skin texture and true-to-life colour.`);
  const model=`a ${man?'male':'female'} model in ${man?'his':'her'} ${s.age}, with ${s.complexion} skin and ${s.hair} hair`;
  if(s.modelRef){lines.push(`${ref(s.modelRef)} shows the model: keep exactly the same person — face, hair, skin tone and identity — but give them the body described below.`);}
  else lines.push(`The model is ${model}.`);
  lines.push(man
    ?`Body: a man who wears ${sizeSummary(size,'men')} — chest ${size.bust} cm, waist ${size.waist} cm, hips ${size.hips} cm, height ${height.cm} cm.`
    :`Body: a woman who wears ${sizeSummary(size,'women')} — bust ${size.bust} cm, waist ${size.waist} cm, hips ${size.hips} cm, height ${height.cm} cm.`);
  lines.push(`Show these proportions accurately and naturally; do not slim, idealise or exaggerate the figure.`);
  if(s.sketch)lines.push(`${ref(s.sketch)} is the designer's flat sketch of the garment. Reproduce its design exactly: silhouette, length, neckline, sleeves, closures, seams, pockets and every drawn detail, fitted to this body. Do not add details that are not in the sketch and do not copy the paper or pencil lines.`);
  lines.push(`Garment: ${s.garmentText||s.spec?.garment||'the garment in the sketch'}.${s.notes?` Designer's notes: ${s.notes}.`:''}`);
  if(s.spec?.details?.length){
    lines.push(`Required design details, checked by the designer. Every one must be clearly and accurately visible wherever this camera angle shows that part of the garment, in the stated position and proportion:`);
    s.spec.details.forEach((d,i)=>lines.push(`  ${i+1}. ${d.part}: ${d.detail}`));
    lines.push(`Treat the sketch as a technical drawing to copy, not as inspiration. Do not simplify, merge or leave out any listed detail, and add nothing that is not listed or drawn.`);
  }
  if(s.fixes?.length)lines.push(`IMPORTANT: a previous attempt left out or changed these details. Make each one prominent and correct this time: ${s.fixes.join('; ')}.`);
  if(s.fabric){
    const repeats=Math.max(1,Math.round(size.waist/s.fabricWidth));
    lines.push(`${ref(s.fabric)} is a photo of the actual fabric. The photographed area is ${s.fabricWidth} cm wide. Make the garment from this exact fabric, copying its colour, print, weave and texture, and keep its real scale: the print should repeat about ${repeats} time${repeats===1?'':'s'} around the waist (${size.waist} cm). Follow the grain naturally over seams and folds.`);
  }else lines.push(`Fabric colour: ${s.colourName||s.colour}.`);
  lines.push(`The fabric is ${fabric.label.toLowerCase()}: ${fabric.drape}. Show realistic drape, gravity, folds and fit tension for this fabric on this exact body size.`);
  lines.push(`Pose: ${VIEWS[s.view]||VIEWS.front}. Setting: ${SETTINGS[s.setting]||SETTINGS.studio}. Whole figure from head to feet in frame with simple shoes that suit the outfit.`);
  lines.push(`No text, no watermark, no logos, no extra people, no mannequin.`);
  return {text:lines.join('\n'),images,size,height};
}

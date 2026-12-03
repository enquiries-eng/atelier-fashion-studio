// Clothing sizes and the body measurements they stand for.
// Women's figures follow typical UK high-street body charts (bust/waist/hips in cm).
// Brands differ by a few centimetres; treat these as a standard reference body.
const WOMEN_UK=[6,8,10,12,14,16,18,20,22,24];
const WOMEN_BUST=[80,84,88,93,98,103,110,117,124,131];
const WOMEN_WAIST=[62,66,70,75,80,85,92,99,106,113];
const WOMEN_HIPS=[87,91,95,100,105,110,117,124,131,138];
// Men's tailoring is sized by chest in inches in both the UK and US; EU adds 10.
const MEN_CHEST_IN=[34,36,38,40,42,44,46,48,50,52];
const MEN_LETTER=['XS','S','M','M','L','L','XL','2XL','3XL','3XL'];

export const SYSTEMS=['UK','US','EU'];
export const HEIGHTS={
  women:{petite:{label:'Petite',cm:158},regular:{label:'Regular',cm:168},tall:{label:'Tall',cm:178}},
  men:{petite:{label:'Short',cm:170},regular:{label:'Regular',cm:178},tall:{label:'Tall',cm:188}}
};

export const SIZES={
  women:WOMEN_UK.map((uk,i)=>({
    key:`w${uk}`,uk:String(uk),us:String(uk-4),eu:String(uk+28),
    bust:WOMEN_BUST[i],waist:WOMEN_WAIST[i],hips:WOMEN_HIPS[i]
  })),
  men:MEN_CHEST_IN.map((inch,i)=>({
    key:`m${inch}`,uk:String(inch),us:String(inch),eu:String(inch+10),letter:MEN_LETTER[i],
    bust:Math.round(inch*2.54),waist:Math.round((inch-6)*2.54),hips:Math.round((inch+1)*2.54)
  }))
};

export function sizeLabel(size,system){
  const value=size[system.toLowerCase()];
  return size.letter?`${value} (${size.letter})`:value;
}
// "UK 14 / US 10 / EU 42", used in the photo brief so the model reads all three.
export function sizeSummary(size,bodyType){
  const kind=bodyType==='men'?' chest':'';
  return `UK ${size.uk}${kind} / US ${size.us}${kind} / EU ${size.eu}${size.letter?` (${size.letter})`:''}`;
}

export function findSize(bodyType,key){
  const list=SIZES[bodyType]||SIZES.women;
  return list.find(s=>s.key===key)||list[Math.floor(list.length/2)-1];
}

// Body measurements for the 3D mannequin engine (all cm).
export function bodyFor(bodyType,size,height){
  const h=HEIGHTS[bodyType][height]?.cm||HEIGHTS[bodyType].regular.cm,women=bodyType==='women';
  const t=SIZES[bodyType].indexOf(size)/(SIZES[bodyType].length-1);
  const chest=Math.min(140,size.bust),waist=Math.min(135,size.waist),hips=Math.min(150,size.hips);
  const ribcage=women?Math.min(115,Math.max(60,chest-12)):Math.min(115,Math.max(60,Math.round(chest*.88)));
  return {
    bodyType,height:h,chest,waist,hips,ribcage,
    inseam:Math.round(h*(women?.465:.46)),
    shoulders:Math.round(women?36+t*8:42+t*10),
    fitChest:chest,fitRibcage:ribcage,fitWaist:waist,fitHips:hips
  };
}

// Reading a sketch into a checklist of design details, and checking a render
// against that checklist. The AI does the looking; these helpers shape the
// requests and validate what comes back.
import {VIEW_LABELS,SKETCH_VIEWS} from './brief.js';

export const PARTS=['Silhouette','Neckline','Bodice','Waist','Skirt','Sleeves','Back','Trim','Embellishment','Ruffles and layers','Closures','Hem','Colour and finish','Other'];

export const SPEC_SCHEMA={type:'object',properties:{
  garment:{type:'string',description:'Short garment name, e.g. "strapless ball gown"'},
  summary:{type:'string',description:'One sentence overview of the design'},
  details:{type:'array',items:{type:'object',properties:{part:{type:'string'},detail:{type:'string'}},required:['part','detail']}}
},required:['garment','details']};

export const CHECK_SCHEMA={type:'object',properties:{
  items:{type:'array',items:{type:'object',properties:{n:{type:'integer'},status:{type:'string',enum:['present','missing','hidden']},note:{type:'string'}},required:['n','status']}},
  extras:{type:'array',items:{type:'string'}}
},required:['items']};

export function readPrompt({garmentText='',notes=''}={},views=['front']){
  return [
    `You are a senior fashion technical designer. Study the attached design sketch${views.length>1?'es':''} very closely and write a checklist of every design detail that is drawn, so a photographer and seamstress could reproduce it exactly.`,
    views.length>1?`The ${views.length} images are sketches of the same garment: ${views.map((v,i)=>`image ${i+1} is the ${SKETCH_VIEWS[v]||v}`).join(', ')}. Combine them into one checklist, and say which view shows each detail when it is only visible from one side (for example back closures).`:'',
    `Give one item per distinct detail, using these parts where they apply: ${PARTS.join(', ')}.`,
    `Be specific and visual: shape, position on the body (wearer's left/right, front/back), where it starts and ends, size relative to the body, number of tiers, rows or pieces, direction of folds or pleats, density of beading, what the trim follows, bows, seams, slits, train length, and how the skirt holds its volume.`,
    `If the sketch shows the same garment from several angles, combine what each view reveals and say which view shows it. If it shows different designs, describe the most prominent one only and say so in the summary.`,
    `Only describe what is drawn. Do not invent colours, fabrics or details that are not shown; say "not shown" rather than guessing.`,
    garmentText?`The designer calls it: ${garmentText}.`:'',
    notes?`Designer's notes (these are true even if not visible): ${notes}.`:'',
    `Reply with JSON only: {"garment": string, "summary": string, "details": [{"part": string, "detail": string}]}. Aim for 8 to 20 details.`
  ].filter(Boolean).join('\n');
}

const clean=(v,max)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
export function parseJson(text){
  if(text&&typeof text==='object')return text;
  const raw=String(text||'').replace(/^\s*```(?:json)?/i,'').replace(/```\s*$/,'').trim();
  try{return JSON.parse(raw);}catch{}
  const start=raw.indexOf('{'),end=raw.lastIndexOf('}');
  if(start>=0&&end>start){try{return JSON.parse(raw.slice(start,end+1));}catch{}}
  throw new Error('The AI reply could not be read. Try again.');
}
export function parseSpec(text){
  const j=parseJson(text);
  const details=(Array.isArray(j.details)?j.details:[]).map(d=>({part:clean(d?.part,40)||'Other',detail:clean(d?.detail,260)})).filter(d=>d.detail&&!/^(not (shown|visible|drawn|clear)|n\/a|none)\.?$/i.test(d.detail)).slice(0,30);
  if(!details.length)throw new Error('The AI could not pick out any details. Check the sketch is clear and try again.');
  return {garment:clean(j.garment,80),summary:clean(j.summary,300),details};
}

export function checkPrompt(spec,view,views=['front']){
  const n=views.length;
  return [
    n>1?`Images 1 to ${n} are the designer's sketches of one garment (${views.map((v,i)=>`${i+1}: ${SKETCH_VIEWS[v]||v}`).join(', ')}). Image ${n+1} is a photograph that should show that design on a model, seen from the ${VIEW_LABELS[view]?.toLowerCase()||'front'}.`:`Image 1 is a designer's sketch. Image 2 is a photograph that should show the same design on a model, seen from the ${VIEW_LABELS[view]?.toLowerCase()||'front'}.`,
    `Check the photograph against each required detail below. For each, answer "present" if it is clearly reproduced, "missing" if it is absent, wrong or clearly different, or "hidden" if that part cannot be seen from this camera angle. Be strict about shape, position and placement; minor differences in fabric texture are fine.`,
    ...spec.details.map((d,i)=>`${i+1}. ${d.part}: ${d.detail}`),
    `Also list any obvious design features in the photograph that are not in the sketch (for example added sleeves, straps or a different neckline) as "extras".`,
    `Reply with JSON only: {"items":[{"n":number,"status":"present"|"missing"|"hidden","note":string}],"extras":[string]}.`
  ].join('\n');
}
export function parseCheck(text,spec){
  const j=parseJson(text),by=new Map();
  for(const it of Array.isArray(j.items)?j.items:[]){const n=Number(it?.n);if(Number.isInteger(n)&&n>=1&&n<=spec.details.length)by.set(n,{status:['present','missing','hidden'].includes(it.status)?it.status:'present',note:clean(it.note,160)});}
  const missing=[],hidden=[];let present=0;
  spec.details.forEach((d,i)=>{const r=by.get(i+1)||{status:'present'};const label=`${d.part}: ${d.detail}`;if(r.status==='missing')missing.push(r.note?`${label} (${r.note})`:label);else if(r.status==='hidden')hidden.push(label);else present++;});
  const extras=(Array.isArray(j.extras)?j.extras:[]).map(x=>clean(x,140)).filter(Boolean).slice(0,6);
  return {present,missing,hidden,extras,total:spec.details.length};
}

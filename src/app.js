import {Capacitor} from '@capacitor/core';
import {Share} from '@capacitor/share';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {SIZES,SYSTEMS,HEIGHTS,findSize,sizeLabel,sizeSummary,bodyFor} from './sizes.js';
import {buildBrief,FABRIC_KINDS,SKETCH_LABELS,SKETCH_VIEWS,sketchFor,VIEW_LABELS,SETTING_LABELS,COMPLEXIONS,AGES,HAIR,MARKERS,MAX_FABRICS,letter} from './brief.js';
import {PROVIDERS,CUSTOM_PRESETS,renderPhoto,readImages,testConnection} from './ai.js';
import {readPrompt,parseSpec,checkPrompt,parseCheck,SPEC_SCHEMA,CHECK_SCHEMA} from './spec.js';
import {getItem,setItem,loadImage,squareCanvas,fitCanvas,averageColour} from './media.js';
import {DEFAULT as ENGINE_DEFAULT,FABRICS,GARMENTS,normaliseDesign} from './engine/design.js';
import {traceSketch,describeShape,classifyShape,fitSketch} from './engine/sketch.js';
import {templateFromText} from './garment-words.js';

const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>(crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));
const STATE_KEY='atelier-state-v1',SETTINGS_KEY='atelier-settings-v1',MAX_RENDERS=60,MAX_COMPARE=4;
const DEFAULTS={bodyType:'women',size:'w12',height:'regular',system:'UK',age:'30s',complexion:'medium',hair:'long dark',setting:'studio',view:'front',fabricKind:'cotton',fabricWidth:20,colour:'#2f3d5c',colourName:'ink navy',garmentText:'',garmentAuto:false,notes:'',template:'aline',length:null,flare:null,compare:false,compareSizes:[],spec:null,checkRenders:true,autoFix:true};
const read=(k,f)=>{try{return {...f,...JSON.parse(localStorage.getItem(k)||'{}')};}catch{return {...f};}};
let state=read(STATE_KEY,DEFAULTS),settings=read(SETTINGS_KEY,{provider:'gemini',key:'',model:'',reader:''});
let specBusy=false,specError='';
const newId=()=>'f'+Math.random().toString(36).slice(2,9);
if(!Array.isArray(state.fabrics)||!state.fabrics.length)state.fabrics=[{id:'a',name:'Main fabric',use:'',kind:state.fabricKind||'cotton',width:state.fabricWidth||20,colour:state.colour||'#2f3d5c',colourName:state.colourName||'ink navy'}];
state.fabrics=state.fabrics.slice(0,MAX_FABRICS).map(f=>({id:String(f.id||newId()),name:String(f.name||''),use:String(f.use||''),kind:FABRIC_KINDS[f.kind]?f.kind:'cotton',width:Math.max(3,Math.min(150,Number(f.width)||20)),colour:/^#[\da-f]{6}$/i.test(f.colour)?f.colour:'#2f3d5c',colourName:String(f.colourName||''),marked:!!f.marked}));
if(!settings.keys)settings.keys={[settings.provider]:settings.key||''};
settings.custom={...CUSTOM_PRESETS.other,...(settings.custom||{})};
if(settings.reader==='google/gemini-2.5-flash')settings.reader='';
const images={modelRef:''},fabricPhotos={};
// Up to four sketches of the garment, one per angle, each with its own fabric markings.
const SLOTS=Object.keys(SKETCH_VIEWS),sketches={},sketchMarks={};
const skKey=(slot,kind)=>slot==='front'?kind:`${kind}:${slot}`;
const mainSketch=()=>sketches.front||SLOTS.map(s=>sketches[s]).find(Boolean)||'';
const sketchList=()=>SLOTS.filter(s=>sketches[s]).map(view=>({view,image:sketches[view]}));
Object.defineProperty(images,'sketch',{get:mainSketch});
if(!SLOTS.includes(state.sketchSlot))state.sketchSlot='front';if(!state.markUsed||typeof state.markUsed!=='object')state.markUsed={front:state.fabrics?.map((f,i)=>f.marked?i:0).filter(Boolean)||[]};let pendingFabric='';let renders=[],current=null,viewer=null,ViewerClass=null,controller=null,toastTimer,rebuildTimer,mode='photo';

const save=()=>{try{localStorage.setItem(STATE_KEY,JSON.stringify(state));}catch{}};
const saveSettings=()=>{try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{toast('Settings could not be saved on this device.');}};
function toast(msg){$('#toast').textContent=msg;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4500);}
function dialog(title,body,{wide=false}={}){const d=$('#dialog');d.className=wide?'wide':'';d.innerHTML=`<div class="dlg"><div class="dlg-head"><h2>${esc(title)}</h2><button class="close" data-close aria-label="Close">×</button></div>${body}</div>`;if(!d.open)d.showModal();return d;}
const sizeName=(key,body=state.bodyType)=>{const s=findSize(body,key);return `${state.system} ${sizeLabel(s,state.system)}`;};
const toJpeg=(canvas,q=.88)=>canvas.toDataURL('image/jpeg',q);

// ---------- Static option lists ----------
function options(el,list,value){el.innerHTML=list.map(([v,l])=>`<option value="${esc(v)}"${v===value?' selected':''}>${esc(l)}</option>`).join('');}
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
function renderStatic(){
  options($('#template'),Object.entries(GARMENTS).map(([k,g])=>[k,g.name]),state.template);
  options($('#age'),AGES.map(a=>[a,cap(a)]),state.age);
  options($('#complexion'),COMPLEXIONS.map(c=>[c,cap(c)]),state.complexion);
  options($('#setting'),Object.entries(SETTING_LABELS),state.setting);
  $('#views').innerHTML=Object.entries(VIEW_LABELS).map(([k,l])=>`<button data-view="${k}" aria-pressed="false">${l}</button>`).join('');
  $('#systems').innerHTML=SYSTEMS.map(s=>`<button data-system="${s}" aria-pressed="false">${s}</button>`).join('');
}

// ---------- Sync UI from state ----------
function sync(){
  const body=state.bodyType;
  if(!HAIR[body].includes(state.hair))state.hair=HAIR[body][0];
  if(!SIZES[body].some(s=>s.key===state.size))state.size=findSize(body,'').key;
  state.compareSizes=state.compareSizes.filter(k=>SIZES[body].some(s=>s.key===k));
  options($('#hair'),HAIR[body].map(h=>[h,cap(h)]),state.hair);
  $('#heights').innerHTML=Object.entries(HEIGHTS[body]).map(([k,h])=>`<button data-height="${k}" aria-pressed="${k===state.height}">${h.label}</button>`).join('');
  $$('[data-body]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.body===body));
  $$('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===state.view));
  $$('[data-system]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.system===state.system));
  $$('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode));
  for(const id of ['age','complexion','setting','template'])$('#'+id).value=state[id];
  $('#garment-text').value=state.garmentText;$('#notes').value=state.notes;
  $('#compare').checked=state.compare;$('#check-renders').checked=state.checkRenders;$('#auto-fix').checked=state.autoFix;$('#auto-fix').disabled=!state.checkRenders;syncSpec();
  // Tape measure
  const selected=state.compare?new Set([state.size,...state.compareSizes]):new Set([state.size]);
  $('#tape').innerHTML=SIZES[body].map(s=>{
    const others=SYSTEMS.filter(x=>x!==state.system&&!(body==='men'&&x!=='EU'&&state.system!=='EU')).map(x=>`${x} ${s[x.toLowerCase()]}`).join(', ');
    const sub=body==='men'?`${s.letter}${state.system==='EU'?'':`, EU ${s.eu}`}`:others;
    return `<button data-size="${s.key}" aria-pressed="${selected.has(s.key)}" aria-label="${esc(sizeSummary(s,body))}">${esc(s[state.system.toLowerCase()])}<small>${esc(sub)}</small></button>`;
  }).join('');
  const s=findSize(body,state.size),h=HEIGHTS[body][state.height];
  $('#measures').innerHTML=`<span><b>${esc(sizeSummary(s,body))}</b></span><span>${body==='men'?'Chest':'Bust'} ${s.bust} cm</span><span>Waist ${s.waist} cm</span><span>Hips ${s.hips} cm</span><span>Height ${h.cm} cm</span>`;
  // Images
  const slot=state.sketchSlot,cur=sketches[slot]||'',label=SKETCH_LABELS[slot].toLowerCase();
  $('#sketch-slots').innerHTML=SLOTS.map(s=>`<button data-slot="${s}" aria-pressed="${s===slot}" class="${sketches[s]?'has':''}" aria-label="${SKETCH_LABELS[s]} sketch${sketches[s]?' (added)':''}">${s==='threequarter'?'3/4':SKETCH_LABELS[s]}</button>`).join('');
  $('#sketch-img').hidden=!cur;$('#sketch-empty').hidden=!!cur;$('#sketch-drop').classList.toggle('has',!!cur);if(cur)$('#sketch-img').src=cur;
  $('#sketch-empty-text').textContent=slot==='front'?'Add a flat sketch: the garment on its own, front view, on plain paper.':`Optional: add a ${label} sketch if you have one. The AI uses every view you add.`;
  $('#sketch-remove').hidden=!cur;$('#sketch-remove').textContent=`Remove ${label} sketch`;
  $('#marks-img').hidden=!(cur&&sketchMarks[slot]);if(cur&&sketchMarks[slot])$('#marks-img').src=sketchMarks[slot];
  $('#mark-open').hidden=!cur||state.fabrics.length<2;$('#mark-open').textContent=sketchMarks[slot]?`Edit fabric markings (${label})`:`Mark fabrics on the ${label} sketch`;
  $('#fabric-add').hidden=state.fabrics.length>=MAX_FABRICS;renderFabrics();
  $('#model-lock').hidden=!images.modelRef;if(images.modelRef)$('#model-ref').src=images.modelRef;
  const compat=GARMENTS[state.template].bodyType===body;
  $('#template-hint').textContent=compat?'The 3D preview uses the nearest of six basic shapes. The photo follows your sketch.':`The 3D figure only offers this shape on the ${body==='men'?'woman':'man'}, so it shows a ${body==='men'?'T-shirt':'dress'}. The photo still follows your sketch.`;
  // Render button
  const count=state.compare?selected.size:1,p={label:settings.provider==='custom'?(settings.custom.name||'your service'):PROVIDERS[settings.provider].label};
  $('#render').textContent=!settings.key?'Connect AI to render':count>1?`Render ${count} sizes`:'Render photo';
  $('#render-hint').textContent=!settings.key?'Photos are made by your own Google Gemini or fal.ai account.':!images.sketch?'Add a sketch to render.':`Uses ${count} image${count>1?'s':''} from your ${p.label} account, about 3–15p each depending on model${state.checkRenders?', plus a quick check of each (well under 1p) and one redo if needed':''}.`;
  $('#key-dot').classList.toggle('on',!!settings.key);$('#settings-label').textContent=settings.key?`${p.label} connected`:'Connect AI';
  $('#render-count').textContent=renders.length;
  save();
}

// ---------- 3D preview (loaded on demand) ----------
function engineDesign(){
  const size=findSize(state.bodyType,state.size),body=bodyFor(state.bodyType,size,state.height);
  let garment=state.template;const same=GARMENTS[garment].bodyType===state.bodyType;if(!same)garment=state.bodyType==='men'?'tshirt':'aline';
  const main=state.fabrics[0],g=GARMENTS[garment],kind=FABRIC_KINDS[main.kind].engine,f=FABRICS[kind];
  return normaliseDesign({...ENGINE_DEFAULT,...body,garment,length:same&&state.length?state.length:g.length,flare:same&&state.flare!=null?state.flare:g.flare,ease:g.ease,fabric:kind,weight:f.weight,stretch:f.stretch,stiffness:f.stiffness,colour:main.colour,pattern:'solid',texture:fabricPhotos[main.id]?'fabric':'',textureScale:main.width});
}
async function ensureViewer(){
  if(viewer)return viewer;
  $('#three-status').textContent='Loading the 3D fitting…';
  try{ViewerClass??=(await import('./engine/viewer.js')).Viewer;viewer=new ViewerClass($('#viewer'),engineDesign(),s=>$('#three-status').textContent=s+' · a quick drape check, not the final look');await applyFabricTo3D();viewer.view(state.view);}
  catch(e){console.error(e);$('#three-status').textContent='3D needs WebGL. Photo renders still work.';}
  return viewer;
}
async function applyFabricTo3D(){if(!viewer)return;const photo=fabricPhotos[state.fabrics[0].id];if(photo){const img=await loadImage(photo),c=squareCanvas(img,512);viewer.setPhoto({id:'fabric',canvas:c,average:averageColour(c)});}else viewer.setPhoto(null);viewer.setAppearance(engineDesign());}
function rebuild3D(){if(!viewer)return;clearTimeout(rebuildTimer);rebuildTimer=setTimeout(()=>{viewer.setDesign(engineDesign());},120);}
function setMode(m){mode=m;$('#photo-pane').hidden=m!=='photo';$('#three-pane').hidden=m!=='3d';sync();if(m==='3d')ensureViewer().then(v=>{v?.resize();v?.view(state.view);});}

// Picks the 3D shape from the words in "What is it?".
let wordTimer;
function matchTemplate(quiet=false){
  const k=templateFromText(state.garmentText);
  if(k&&k!==state.template){state.template=k;state.length=null;state.flare=null;sync();rebuild3D();if(!quiet)toast(`3D shape set to ${GARMENTS[k].name.toLowerCase()}.`);}
}

// ---------- Sketch reading: the AI's checklist of details ----------
function syncSpec(){
  $('#spec').hidden=!images.sketch;if(!images.sketch)return;
  const st=$('#spec-status');st.className='spec-status';
  if(specBusy){st.classList.add('reading');st.textContent='Reading your sketch for every detail…';}
  else if(specError){st.classList.add('error');st.textContent=specError;}
  else if(!settings.key)st.innerHTML='Connect an AI service and it will study the sketch and list every detail here, for you to check before rendering. <button class="link-btn" id="spec-connect">Connect AI</button>';
  else if(!state.spec)st.textContent='The sketch has not been read yet.';
  else st.textContent=(state.spec.summary?state.spec.summary+' ':'')+'Check each line and correct anything it got wrong. Renders must include all of these.';
  $('#spec-read').hidden=!settings.key||specBusy;$('#spec-read').textContent=state.spec?'Read again':'Read sketch';
  $('#spec-add').hidden=!state.spec||specBusy;
  const list=$('#spec-list'),key=JSON.stringify(state.spec?.details||[]);
  if(list.dataset.key!==key&&!list.contains(document.activeElement)){
    list.dataset.key=key;
    list.innerHTML=(state.spec?.details||[]).map((d,i)=>`<li><input class="spec-part" data-i="${i}" value="${esc(d.part)}" aria-label="Part ${i+1}"><textarea class="spec-detail" data-i="${i}" rows="2" aria-label="Detail ${i+1}">${esc(d.detail)}</textarea><button class="spec-remove" data-spec-remove="${i}" aria-label="Remove detail ${i+1}">×</button></li>`).join('');
  }
}
async function readSpec(signal){
  if(!images.sketch||!settings.key||specBusy)return;
  specBusy=true;specError='';syncSpec();
  try{
    const text=await readImages({...settings,onReader:rememberReader,prompt:readPrompt(state,sketchList().map(x=>x.view)),images:sketchList().map(x=>x.image),schema:SPEC_SCHEMA,signal});
    state.spec=parseSpec(text);
    if(!state.garmentText||state.garmentAuto){state.garmentText=state.spec.garment||state.garmentText;state.garmentAuto=true;$('#garment-text').value=state.garmentText;matchTemplate(true);}
  }catch(e){if(e.name==='AbortError'){specBusy=false;sync();throw e;}specError=e.message;}
  finally{specBusy=false;sync();}
}
$('#spec-list').addEventListener('input',e=>{const i=Number(e.target.dataset.i);if(!state.spec||!Number.isInteger(i)||!state.spec.details[i])return;const field=e.target.classList.contains('spec-part')?'part':'detail';state.spec.details[i][field]=e.target.value;$('#spec-list').dataset.key=JSON.stringify(state.spec.details);save();});
// Blank lines are left out of requests rather than removed while typing.
function rememberReader(m){settings.reader=m;saveSettings();toast(`Switched the sketch-reading model to ${m}, as the previous one has been retired.`);}
// Contrast fabrics become extra items to check in each photo.
function checkSpec(spec){
  const extra=state.fabrics.length>1?state.fabrics.slice(1).map((f,i)=>({part:'Fabric',detail:`fabric ${letter(i+1)} (${f.name||FABRIC_KINDS[f.kind].label}${fabricPhotos[f.id]?'':`, ${f.colourName||f.colour}`}) used for ${f.use||'its marked areas'}, clearly different from the main fabric`})):[];
  return {...(spec||{garment:'',summary:''}),details:[...(spec?.details||[]),...extra]};
}
const activeSpec=()=>state.spec?{...state.spec,details:state.spec.details.filter(d=>d.detail.trim())}:null;

// ---------- Uploads ----------
async function addSketch(file){
  let img;try{img=await loadImage(file);}catch(e){toast(e.message);return;}
  const slot=state.sketchSlot,traceIt=slot==='front'||!sketches.front;
  sketches[slot]=toJpeg(fitCanvas(img,1024));setItem(skKey(slot,'sketch'),sketches[slot]);state.spec=null;specError='';
  if(sketchMarks[slot]){sketchMarks[slot]='';setItem(skKey(slot,'marks'),'');state.markUsed[slot]=[];refreshMarked();}
  if(!traceIt){toast(`${SKETCH_LABELS[slot]} sketch added. The AI will read all your sketches together.`);sync();readSpec();return;}
  try{
    const small=fitCanvas(img,320),shape=describeShape(traceSketch(small.getContext('2d').getImageData(0,0,small.width,small.height)));
    const garment=templateFromText(state.garmentText)||classifyShape(shape),fit=fitSketch(shape,engineDesign(),garment);
    state.template=garment;state.length=fit.design.length;state.flare=fit.design.flare;
    if(!state.garmentText||state.garmentAuto){state.garmentText=GARMENTS[garment].name;state.garmentAuto=true;}
    toast(`Sketch added. Its outline reads as ${GARMENTS[garment].name.toLowerCase()} for the 3D preview.`);
  }catch{state.length=null;state.flare=null;const k=templateFromText(state.garmentText);if(k)state.template=k;toast('Sketch added. Its outline could not be traced for 3D, but photo renders will follow it.');}
  sync();rebuild3D();readSpec();
}
// ---------- Fabrics ----------
function fabricCard(f,i){
  const photo=fabricPhotos[f.id],kinds=Object.entries(FABRIC_KINDS).map(([k,x])=>`<option value="${k}"${k===f.kind?' selected':''}>${x.label}</option>`).join('');
  return `<article class="fab" data-fab="${f.id}">
    <header class="fab-head"><span class="fab-letter" style="--m:${MARKERS[i].hex}">${letter(i)}</span><input class="fab-name" data-field="name" value="${esc(f.name)}" placeholder="${i?'Contrast fabric':'Main fabric'}" aria-label="Fabric ${letter(i)} name">${i?`<button class="fab-remove" data-fab-remove="${f.id}" aria-label="Remove fabric ${letter(i)}">×</button>`:''}</header>
    <div class="fab-row"><div class="fab-swatch" data-fab-drop="${f.id}">${photo?`<img src="${photo}" alt="Fabric ${letter(i)} photo">`:`<span style="background:${f.colour}"></span>`}</div>
      <div class="fab-actions"><button class="btn small" data-fab-camera="${f.id}">Take photo</button><button class="btn small" data-fab-pick="${f.id}">Choose file</button>${photo?`<button class="link-btn" data-fab-clear="${f.id}">Use a colour instead</button>`:''}</div></div>
    ${photo?`<label class="field"><span>Width of fabric in the photo</span><span class="unit-input"><input type="number" inputmode="numeric" min="3" max="150" data-field="width" value="${f.width}"><span>cm</span></span></label>`
      :`<div class="colour-row"><label class="field"><span>Colour</span><input type="color" data-field="colour" value="${f.colour}"></label><label class="field grow"><span>Colour name</span><input data-field="colourName" maxlength="40" value="${esc(f.colourName)}" placeholder="e.g. ivory"></label></div>`}
    <label class="field"><span>Used for</span><input data-field="use" maxlength="140" value="${esc(f.use)}" placeholder="${i?'e.g. bust darts and side panels':'everything else (optional)'}"></label>
    <label class="field"><span>Type</span><select data-field="kind">${kinds}</select></label>
  </article>`;
}
function renderFabrics(){
  const list=$('#fabric-list'),key=JSON.stringify(state.fabrics.map(f=>[f.id,!!fabricPhotos[f.id],fabricPhotos[f.id]?'':f.colour]));
  if(list.dataset.key===key&&list.children.length)return;
  if(list.contains(document.activeElement)&&list.dataset.key===key)return;
  list.dataset.key=key;list.innerHTML=state.fabrics.map(fabricCard).join('');
}
const fabById=id=>state.fabrics.find(f=>f.id===id);
async function addFabricPhoto(id,file){
  let img;try{img=await loadImage(file);}catch(e){toast(e.message);return;}
  fabricPhotos[id]=toJpeg(squareCanvas(img,1024),.9);await setItem('fabric:'+id,fabricPhotos[id]);
  sync();if(id===state.fabrics[0].id)applyFabricTo3D();
  $(`[data-fab="${id}"] [data-field=width]`)?.select();toast('Fabric added. Enter how wide the photographed area is, in cm.');
}
$('#fabric-list').addEventListener('input',e=>{
  const card=e.target.closest('[data-fab]'),field=e.target.dataset.field,f=card&&fabById(card.dataset.fab);if(!f||!field)return;
  f[field]=field==='width'?Math.max(3,Math.min(150,Math.round(Number(e.target.value)||20))):e.target.value;save();
  if(field==='colour')card.querySelector('.fab-swatch span')?.style.setProperty('background',f.colour);
  if(f===state.fabrics[0]){if(field==='kind')rebuild3D();else if(['colour','width'].includes(field))viewer?.setAppearance(engineDesign());}
});
$('#fabric-list').addEventListener('change',e=>{if(e.target.dataset.field)$('#fabric-list').dataset.key='';});
for(const id of ['#fabric-camera-input','#fabric-file-input'])$(id).addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';if(file&&pendingFabric)addFabricPhoto(pendingFabric,file);});
$('#fabric-list').addEventListener('dragover',e=>{const d=e.target.closest('[data-fab-drop]');if(d){e.preventDefault();d.classList.add('dragging');}});
$('#fabric-list').addEventListener('dragleave',e=>e.target.closest('[data-fab-drop]')?.classList.remove('dragging'));
$('#fabric-list').addEventListener('drop',e=>{const d=e.target.closest('[data-fab-drop]');if(!d)return;e.preventDefault();d.classList.remove('dragging');const f=e.dataTransfer.files?.[0];if(f?.type.startsWith('image/'))addFabricPhoto(d.dataset.fabDrop,f);});
// Everything the brief needs about each fabric, in order A, B, C…
function briefFabrics(){return state.fabrics.map(f=>({...f,image:fabricPhotos[f.id]||''}));}
function fabricSummary(){return state.fabrics.map((f,i)=>`${state.fabrics.length>1?letter(i)+': ':''}${f.name||FABRIC_KINDS[f.kind].label}${fabricPhotos[f.id]?` (photo, ${f.width} cm)`:f.colourName?` (${f.colourName})`:''}`).join('; ');}

function wireUpload(kind,handler){
  $(`#${kind}-camera`).onclick=()=>$(`#${kind}-camera-input`).click();$(`#${kind}-pick`).onclick=()=>$(`#${kind}-file-input`).click();
  for(const id of [`#${kind}-camera-input`,`#${kind}-file-input`])$(id).addEventListener('change',e=>{const f=e.target.files?.[0];e.target.value='';if(f)handler(f);});
  const drop=$(`#${kind}-drop`);
  drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('dragging');});drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('dragging');const f=e.dataTransfer.files?.[0];if(f?.type.startsWith('image/'))handler(f);});
}

// ---------- Rendering ----------
function busy(on,text=''){$('#busy').hidden=!on;$('#busy-text').textContent=text;$('#render').disabled=on;if(on){setMode('photo');}}
async function shrink(dataUrl,max=1400){const img=await loadImage(dataUrl);return toJpeg(fitCanvas(img,max),.9);}
function showPhoto(r){current=r;$('#photo').hidden=!r;$('#photo-empty').hidden=!!r;if(r){$('#photo').src=r.image;$('#photo').alt=`${r.garment||'Garment'} on a model, ${r.sizeText}, ${VIEW_LABELS[r.view]} view`;}}
async function render(){
  if(!settings.key){openSettings();return;}
  if(!images.sketch){toast('Add a sketch first. The photo is built from it.');$('#sketch-camera').focus();return;}
  if(specBusy){toast('Still reading your sketch. Render again in a moment.');return;}
  const sizes=state.compare?[state.size,...state.compareSizes.filter(k=>k!==state.size)]:[state.size];
  const batch=sizes.length>1?uid():'',made=[];controller=new AbortController();
  let ref=images.modelRef;
  try{
    if(!state.spec){busy(true,'Reading your sketch for every detail first…');await readSpec(controller.signal);}
    for(const [i,key] of sizes.entries()){
      let best=null,fixes=[],brief,attempts=0;
      for(;;){
        attempts++;
        busy(true,`Rendering ${sizeName(key)}${sizes.length>1?` (${i+1} of ${sizes.length})`:''}${attempts>1?', second attempt to include missing details':''}… this usually takes 10–60 seconds.`);
        const spec=activeSpec();brief=buildBrief({...state,spec,size:key,sketches:sketchList(),fabrics:briefFabrics(),markedSketches:await markedSketches(),modelRef:ref,fixes});
        const image=await shrink(await renderPhoto({...settings,prompt:brief.text,images:brief.images,signal:controller.signal}));
        let check=null;
        if(state.checkRenders&&checkSpec(spec).details.length){
          busy(true,'Checking the photo against your sketch, detail by detail…');
          try{check=parseCheck(await readImages({...settings,onReader:rememberReader,prompt:checkPrompt(checkSpec(spec),state.view,sketchList().map(x=>x.view)),images:[...sketchList().map(x=>x.image),toJpeg(fitCanvas(await loadImage(image),1024),.85)],schema:CHECK_SCHEMA,signal:controller.signal}),checkSpec(spec));}
          catch(e){if(e.name==='AbortError')throw e;check={error:e.message};}
        }
        const score=c=>c&&!c.error?c.missing.length+c.extras.length:99;
        if(!best||score(check)<score(best.check))best={image,check,brief};
        if(check&&!check.error&&(check.missing.length||check.extras.length)&&state.autoFix&&attempts<2){fixes=[...check.missing,...check.extras.map(x=>`do not add: ${x}`)];continue;}
        break;
      }
      const image=best.image;brief=best.brief;
      // Later sizes in a comparison reuse the first model so only the body changes.
      if(!ref&&sizes.length>1)ref=toJpeg(fitCanvas(await loadImage(image),768),.85);
      const s=findSize(state.bodyType,key);
      const r={id:uid(),batch,image,sizeKey:key,bodyType:state.bodyType,sizeText:sizeSummary(s,state.bodyType),measures:`${state.bodyType==='men'?'Chest':'Bust'} ${s.bust}, waist ${s.waist}, hips ${s.hips}, height ${brief.height.cm} cm`,view:state.view,garment:state.garmentText,fabric:fabricSummary(),date:new Date().toISOString(),prompt:brief.text,provider:settings.provider==='custom'?`${settings.custom.name||'Custom service'}, ${settings.custom.imageModel}`:`${PROVIDERS[settings.provider].label}, ${settings.model||PROVIDERS[settings.provider].defaultModel}`,check:best.check,attempts};
      renders.unshift(r);made.push(r);renders=renders.slice(0,MAX_RENDERS);await setItem('renders',renders);showPhoto(r);renderSheet();
    }
    toast(made.length>1?`${made.length} sizes rendered. Compare them in Renders.`:'Render saved to Renders.');
    if(made.length>1)$('#renders').scrollIntoView({behavior:'smooth'});
  }catch(e){
    if(e.name==='AbortError')toast(made.length?`Stopped after ${made.length} render${made.length>1?'s':''}.`:'Render cancelled.');
    else dialog('The photo could not be rendered',`<p class="error">${esc(e.message)}</p><p>Nothing was saved. ${e.status===401||e.status===403?'Open AI settings to check your key.':'You can try again; results vary between attempts.'}</p><div class="dlg-actions">${e.status===401||e.status===403?'<button class="btn" id="dlg-settings">AI settings</button>':''}<button class="btn primary" data-close>OK</button></div>`);
  }finally{busy(false);controller=null;sync();}
}

// ---------- Renders contact sheet ----------
function shot(r){return `<figure class="shot"><button class="shot" data-shot="${r.id}"><img src="${r.image}" alt="${esc(r.sizeText)}, ${VIEW_LABELS[r.view]}" loading="lazy"><figcaption><b>${esc(r.sizeText.split(' / ')[0])}</b><span>${VIEW_LABELS[r.view]}, ${esc(r.fabric.split(',')[0])}</span>${checkBadge(r.check)}</figcaption></button></figure>`;}
function checkBadge(c){if(!c||c.error)return '';const n=c.missing.length+c.extras.length;return n?`<span class="badge warn">${n} detail${n>1?'s':''} off</span>`:`<span class="badge ok">All ${c.present} details</span>`;}
function checkReport(r){
  const c=r.check;if(!c)return '<li><b>Sketch check:</b> not run</li>';if(c.error)return `<li><b>Sketch check:</b> could not run (${esc(c.error)})</li>`;
  const list=(t,a)=>a.length?`<p class="hint" style="margin-top:10px"><b>${t}</b></p><ul class="check-list">${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
  return `<li><b>Sketch check:</b> ${c.present} of ${c.total} details present${c.hidden.length?`, ${c.hidden.length} not visible from this angle`:''}${r.attempts>1?'. Redone once to fix missing details':''}.</li></ul>${list('Missing or different',c.missing)}${list('Added, not in the sketch',c.extras)}<ul class="facts">`;
}
function renderSheet(){
  const seen=new Set(),parts=[];
  for(const r of renders){
    if(r.batch){if(seen.has(r.batch))continue;seen.add(r.batch);const order=k=>SIZES[r.bodyType].findIndex(s=>s.key===k),group=renders.filter(x=>x.batch===r.batch).sort((a,b)=>order(a.sizeKey)-order(b.sizeKey));parts.push(`<div class="batch"><p class="batch-title">Size comparison: ${esc(group[0].garment||'garment')}, ${VIEW_LABELS[r.view].toLowerCase()} view</p>${group.map(shot).join('')}</div>`);}
    else parts.push(shot(r));
  }
  $('#sheet').innerHTML=parts.join('');$('#render-count').textContent=renders.length;
}
function openShot(id){
  const r=renders.find(x=>x.id===id);if(!r)return;
  dialog(`${r.sizeText}`,`<div class="viewer-dlg"><img src="${r.image}" alt=""><div><ul class="facts"><li><b>Garment:</b> ${esc(r.garment||'From sketch')}</li><li><b>Body:</b> ${esc(r.measures)}</li><li><b>View:</b> ${VIEW_LABELS[r.view]}</li><li><b>Fabric:</b> ${esc(r.fabric)}</li><li><b>Made with:</b> ${esc(r.provider)}</li>${checkReport(r)}<li><b>Date:</b> ${new Date(r.date).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})}</li></ul><div class="dlg-actions" style="justify-content:flex-start"><button class="btn primary" data-download="${r.id}">Download</button><button class="btn" data-lock="${r.id}">Use this model</button><button class="btn" data-stage="${r.id}">Show on stage</button><button class="btn" data-delete="${r.id}">Delete</button></div><p class="hint">“Use this model” keeps this person's face and look for future renders, including other sizes.</p><details class="brief"><summary>The brief sent to the AI</summary><pre>${esc(r.prompt)}</pre></details></div></div>`,{wide:true});
}
async function download(r){
  const name=`atelier-${r.sizeText.split(' / ')[0].replace(/\s+/g,'-').toLowerCase()}-${r.view}.jpg`;
  if(Capacitor.isNativePlatform()){try{const file=await Filesystem.writeFile({path:name,data:r.image.split(',')[1],directory:Directory.Cache});await Share.share({title:'Atelier render',files:[file.uri],dialogTitle:'Save or share this render'});}catch{toast('Sharing was cancelled.');}return;}
  const a=document.createElement('a');a.href=r.image;a.download=name;a.click();
}

// ---------- Settings ----------
function openSettings(draft){
  // Work on a copy so Cancel leaves everything as it was.
  const d=draft||{provider:settings.provider,keys:{...settings.keys,[settings.provider]:settings.key},prefs:{...(settings.prefs||{}),[settings.provider]:{model:settings.model,reader:settings.reader}},custom:{...settings.custom}};
  const p=d.provider,P=PROVIDERS[p],pref=d.prefs[p]||{},c=d.custom,key=d.keys[p]||'';
  const opt=(v,l,sel)=>`<option value="${esc(v)}"${v===sel?' selected':''}>${esc(l)}</option>`;
  const providerLabel=k=>k==='custom'?'Another service (OpenAI-compatible)':PROVIDERS[k].label;
  let body;
  if(p==='custom'){
    body=`<label class="field"><span>Start from</span><select id="set-preset">${opt('','Choose a preset…','')}${opt('openai','OpenAI','')}${opt('openrouter','OpenRouter','')}${opt('other','Other provider','')}</select></label>
    <label class="field"><span>Service name</span><input id="set-name" value="${esc(c.name)}" placeholder="e.g. my provider"></label>
    <label class="field"><span>Base address (API URL)</span><input id="set-base" value="${esc(c.baseUrl)}" placeholder="https://api.example.com/v1" spellcheck="false" inputmode="url"></label>
    <label class="field"><span>API key</span><input id="set-key" type="password" autocomplete="off" spellcheck="false" value="${esc(key)}" placeholder="Paste your key"></label>
    <label class="field"><span>How it makes photos</span><select id="set-method">${opt('chat','Chat with image output (OpenRouter style)',c.method)}${opt('images','Image edits endpoint (OpenAI style)',c.method)}</select></label>
    <label class="field"><span>Photo model</span><input id="set-image-model" value="${esc(c.imageModel)}" placeholder="a model that creates images" spellcheck="false"></label>
    <label class="field"><span>Sketch-reading model</span><input id="set-read-model" value="${esc(c.readModel)}" placeholder="a model that can look at images" spellcheck="false"></label>
    <details class="brief" style="margin-top:14px"><summary>Advanced</summary><label class="field"><span>Key header name</span><input id="set-header" value="${esc(c.authHeader)}" placeholder="Authorization (sends Bearer key)" spellcheck="false"></label><p class="hint">Only change this if your provider asks for the key in a different header, such as api-key.</p></details>
    <p class="hint">Use the details from your provider's API page. The photo model must be able to create images from reference images; the reading model must accept images. Some services block requests from websites. If yours does, the Android app will still work.</p>`;
  }else{
    const model=pref.model||P.defaultModel,isCustom=!P.models.includes(model);
    body=`<label class="field"><span>API key</span><input id="set-key" type="password" autocomplete="off" spellcheck="false" value="${esc(key)}" placeholder="Paste your key"></label>
    <p class="hint">${esc(P.keyHelp)}</p>
    <label class="field"><span>Photo model</span><select id="set-model">${P.models.map(m=>opt(m,m,model)).join('')}<option value="__custom"${isCustom?' selected':''}>Other…</option></select></label>
    <label class="field" id="set-custom-wrap"${isCustom?'':' hidden'}><span>Model name</span><input id="set-custom" value="${isCustom?esc(model):''}" placeholder="exact model name"></label>
    <label class="field"><span>Sketch-reading model</span><input id="set-reader" list="reader-list" value="${esc(pref.reader||P.defaultReader)}" spellcheck="false"><datalist id="reader-list">${P.readers.map(m=>`<option value="${m}">`).join('')}</datalist></label>`;
  }
  dialog('Connect an AI service',`<form id="settings-form"><p>Photos are made, and sketches read, by an AI service using your own account. You pay the provider directly.</p>
  <label class="field"><span>Service</span><select id="set-provider">${['gemini','fal','custom'].map(k=>opt(k,providerLabel(k),p)).join('')}</select></label>
  ${body}
  <p class="hint">Keys are kept only on this device. When you render, your sketch, fabric photos and the brief are sent to the service you choose.</p>
  <p class="hint" id="set-test-result" role="status"></p>
  <div class="dlg-actions"><button type="button" class="btn" id="set-test">Test connection</button>${key?'<button type="button" class="btn" id="set-forget">Forget key</button>':''}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
  const collect=()=>{
    d.keys[p]=$('#set-key').value.trim();
    if(p==='custom')d.custom={name:$('#set-name').value.trim(),baseUrl:$('#set-base').value.trim(),method:$('#set-method').value,imageModel:$('#set-image-model').value.trim(),readModel:$('#set-read-model').value.trim(),authHeader:$('#set-header').value.trim()};
    else{const m=$('#set-model').value;d.prefs[p]={model:m==='__custom'?$('#set-custom').value.trim():m,reader:$('#set-reader').value.trim()};}
    return d;
  };
  const toSettings=d=>({provider:d.provider,keys:d.keys,key:d.keys[d.provider]||'',prefs:d.prefs,model:d.prefs[d.provider]?.model||'',reader:d.prefs[d.provider]?.reader||'',custom:d.custom});
  $('#set-provider').onchange=()=>{collect();d.provider=$('#set-provider').value;openSettings(d);};
  if(p==='custom')$('#set-preset').onchange=e=>{const pr=CUSTOM_PRESETS[e.target.value];if(!pr)return;collect();d.custom={...pr};openSettings(d);$('#set-key').focus();};
  else $('#set-model').onchange=()=>{$('#set-custom-wrap').hidden=$('#set-model').value!=='__custom';};
  $('#set-test').onclick=async()=>{
    const out=$('#set-test-result');out.textContent='Testing…';
    try{const reply=await testConnection(toSettings(collect()));out.textContent=`Connected. The reading model replied “${reply}”. Photos are only tested when you render.`;}
    catch(err){out.innerHTML=`<span class="error">${esc(err.message)}</span>`;}
  };
  $('#settings-form').onsubmit=e=>{e.preventDefault();settings=toSettings(collect());saveSettings();$('#dialog').close();sync();
    const label=settings.provider==='custom'?(settings.custom.name||'Your service'):PROVIDERS[settings.provider].label;
    toast(settings.key?`${label} connected. Add a sketch and render.`:'No key saved.');if(settings.key&&images.sketch&&!state.spec)readSpec();};
}

// ---------- Marking fabrics on the sketch ----------
let markerPen=1;
function refreshMarked(){state.fabrics.forEach((f,i)=>f.marked=SLOTS.some(s=>sketchMarks[s]&&(state.markUsed[s]||[]).includes(i)));}
async function markedSketches(){return Promise.all(SLOTS.filter(s=>sketches[s]&&sketchMarks[s]).map(async view=>({view,image:await markedSketch(view),used:state.markUsed[view]||[]})));}
function clearAllMarks(){for(const s of SLOTS){if(sketchMarks[s]){sketchMarks[s]='';setItem(skKey(s,'marks'),'');}}state.markUsed={};refreshMarked();}
async function markedSketch(slot){
  const sk=await loadImage(sketches[slot]),mk=await loadImage(sketchMarks[slot]),c=document.createElement('canvas');
  c.width=sk.naturalWidth;c.height=sk.naturalHeight;const x=c.getContext('2d');x.drawImage(sk,0,0);x.globalAlpha=.6;x.drawImage(mk,0,0,c.width,c.height);
  return toJpeg(c,.88);
}
async function openMarker(){
  const slot=state.sketchSlot;
  if(!sketches[slot]||state.fabrics.length<2)return;
  if(markerPen<1||markerPen>=state.fabrics.length)markerPen=1;
  const sk=await loadImage(sketches[slot]);
  dialog(`Mark where each fabric goes: ${SKETCH_LABELS[slot].toLowerCase()} sketch`,`<div class="marker"><div class="marker-stage"><canvas id="mk-base"></canvas><canvas id="mk-paint" class="paint" aria-label="Sketch for painting fabric areas"></canvas></div>
    <div class="marker-tools"><p class="hint" style="margin:0">Choose a fabric, then paint over the parts made from it: darts, panels, trims, facings. Anything left unpainted is fabric A${state.fabrics[0].name?` (${esc(state.fabrics[0].name)})`:''}.</p>
    ${state.fabrics.slice(1).map((f,i)=>`<button type="button" class="pen" data-pen="${i+1}" aria-pressed="${i+1===markerPen}" style="--m:${MARKERS[i+1].hex}"><i></i>Fabric ${letter(i+1)}${f.name?`: ${esc(f.name)}`:''}</button>`).join('')}
    <button type="button" class="pen" data-pen="0" aria-pressed="false" style="--m:repeating-linear-gradient(45deg,#ccc 0 3px,#fff 3px 6px)"><i></i>Eraser</button>
    <label for="mk-size">Brush size<input type="range" id="mk-size" min="3" max="60" value="14"></label>
    <div class="row"><button type="button" class="btn small" id="mk-undo">Undo</button><button type="button" class="btn small" id="mk-clear">Clear all</button></div></div></div>
    <div class="dlg-actions"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mk-save">Save markings</button></div>`,{wide:true});
  const base=$('#mk-base'),paint=$('#mk-paint'),ctx=paint.getContext('2d');
  base.width=paint.width=sk.naturalWidth;base.height=paint.height=sk.naturalHeight;base.getContext('2d').drawImage(sk,0,0);
  if(sketchMarks[slot])ctx.drawImage(await loadImage(sketchMarks[slot]),0,0,paint.width,paint.height);
  const history=[];let drawing=false,last=null;
  const pos=e=>{const r=paint.getBoundingClientRect();return [(e.clientX-r.left)*paint.width/r.width,(e.clientY-r.top)*paint.height/r.height];};
  const stroke=(a,b)=>{const scale=paint.width/paint.getBoundingClientRect().width;ctx.lineCap=ctx.lineJoin='round';ctx.lineWidth=Number($('#mk-size').value)*scale;ctx.globalCompositeOperation=markerPen?'source-over':'destination-out';ctx.strokeStyle=markerPen?MARKERS[markerPen].hex:'#000';ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();};
  const snap=()=>{history.push(ctx.getImageData(0,0,paint.width,paint.height));if(history.length>25)history.shift();};
  paint.onpointerdown=e=>{e.preventDefault();paint.setPointerCapture(e.pointerId);snap();drawing=true;last=pos(e);stroke(last,last);};
  paint.onpointermove=e=>{if(!drawing)return;const p=pos(e);stroke(last,p);last=p;};
  paint.onpointerup=paint.onpointercancel=()=>{drawing=false;};
  $('#mk-undo').onclick=()=>{const h=history.pop();if(h)ctx.putImageData(h,0,0);};
  $('#mk-clear').onclick=()=>{snap();ctx.clearRect(0,0,paint.width,paint.height);};
  $('#mk-save').onclick=async()=>{
    // Work out which fabrics were actually painted, from the pixel colours.
    const data=ctx.getImageData(0,0,paint.width,paint.height).data,used=new Set(),rgb=MARKERS.map(m=>[1,3,5].map(i=>parseInt(m.hex.slice(i,i+2),16)));
    for(let i=0;i<data.length;i+=4*5){if(data[i+3]<160)continue;let best=1,dist=1e9;for(let k=1;k<state.fabrics.length;k++){const dd=(data[i]-rgb[k][0])**2+(data[i+1]-rgb[k][1])**2+(data[i+2]-rgb[k][2])**2;if(dd<dist){dist=dd;best=k;}}used.add(best);}
    state.markUsed[slot]=[...used];
    sketchMarks[slot]=used.size?paint.toDataURL('image/png'):'';await setItem(skKey(slot,'marks'),sketchMarks[slot]);refreshMarked();$('#dialog').close();sync();
    toast(used.size?`Markings saved for fabric ${[...used].sort().map(letter).join(', ')}. They are sent with every render.`:'No markings saved.');
  };
}

// ---------- Events ----------
document.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;const d=b.dataset;
  if('close' in d){$('#dialog').close();return;}
  if(d.mode){setMode(d.mode);return;}
  if(d.view){state.view=d.view;sync();viewer?.view(d.view);return;}
  if(d.body){if(d.body!==state.bodyType){state.bodyType=d.body;state.size=findSize(d.body,'').key;state.compareSizes=[];images.modelRef='';setItem('modelRef','');}sync();rebuild3D();return;}
  if(d.height){state.height=d.height;sync();rebuild3D();return;}
  if(d.system){state.system=d.system;sync();return;}
  if(d.size){
    if(state.compare&&d.size!==state.size){const set=new Set(state.compareSizes);if(set.has(d.size))set.delete(d.size);else if(set.size+1<MAX_COMPARE)set.add(d.size);else toast(`Compare up to ${MAX_COMPARE} sizes at once.`);state.compareSizes=[...set];}
    else if(!state.compare){state.size=d.size;rebuild3D();}
    sync();return;
  }
  if(d.specRemove!==undefined&&state.spec){state.spec.details.splice(Number(d.specRemove),1);$('#spec-list').dataset.key='';sync();return;}
  if(d.fabCamera||d.fabPick){pendingFabric=d.fabCamera||d.fabPick;$(d.fabCamera?'#fabric-camera-input':'#fabric-file-input').click();return;}
  if(d.fabClear){delete fabricPhotos[d.fabClear];setItem('fabric:'+d.fabClear,'');sync();if(d.fabClear===state.fabrics[0].id)applyFabricTo3D();return;}
  if(d.fabRemove){const i=state.fabrics.findIndex(f=>f.id===d.fabRemove);if(i>0){state.fabrics.splice(i,1);delete fabricPhotos[d.fabRemove];setItem('fabric:'+d.fabRemove,'');if(SLOTS.some(s=>sketchMarks[s])){clearAllMarks();toast('Fabric removed. Fabric letters have moved, so the markings were cleared; mark the sketches again.');}sync();}return;}
  if(d.pen!==undefined){markerPen=Number(d.pen);$$('[data-pen]').forEach(b=>b.setAttribute('aria-pressed',b===e.target.closest('button')));return;}
  if(d.slot){state.sketchSlot=d.slot;sync();return;}
  if(d.shot){openShot(d.shot);return;}
  if(d.download){const r=renders.find(x=>x.id===d.download);if(r)download(r);return;}
  if(d.stage){const r=renders.find(x=>x.id===d.stage);if(r){showPhoto(r);setMode('photo');$('#dialog').close();$('#stage').scrollIntoView({behavior:'smooth'});}return;}
  if(d.lock){const r=renders.find(x=>x.id===d.lock);if(r){images.modelRef=toJpeg(fitCanvas(await loadImage(r.image),768),.85);setItem('modelRef',images.modelRef);$('#dialog').close();sync();toast('This model will be used for future renders.');}return;}
  if(d.delete){renders=renders.filter(x=>x.id!==d.delete);await setItem('renders',renders);if(current?.id===d.delete)showPhoto(renders[0]||null);renderSheet();sync();$('#dialog').close();toast('Render deleted.');return;}
  switch(b.id){
    case 'render':render();break;
    case 'cancel':controller?.abort();break;
    case 'open-settings':case 'dlg-settings':openSettings();break;
    case 'set-forget':settings.key='';settings.keys[settings.provider]='';saveSettings();$('#dialog').close();sync();toast('Key removed from this device.');break;
    case 'sketch-remove':{const slot=state.sketchSlot;sketches[slot]='';setItem(skKey(slot,'sketch'),'');sketchMarks[slot]='';setItem(skKey(slot,'marks'),'');state.markUsed[slot]=[];refreshMarked();state.spec=null;if(slot==='front'){state.length=null;state.flare=null;rebuild3D();}sync();if(mainSketch())readSpec();break;}
    case 'fabric-add':if(state.fabrics.length<MAX_FABRICS){state.fabrics.push({id:newId(),name:'',use:'',kind:'cotton',width:20,colour:'#c9a227',colourName:''});sync();$(`[data-fab="${state.fabrics.at(-1).id}"] .fab-name`)?.focus();if(images.sketch)toast('Say what it is used for, then mark where it goes on the sketch.');}break;
    case 'mark-open':openMarker();break;
    case 'spec-read':readSpec();break;
    case 'spec-connect':openSettings();break;
    case 'spec-add':if(state.spec){state.spec.details.push({part:'Other',detail:''});$('#spec-list').dataset.key='';sync();$$('.spec-detail').at(-1)?.focus();}break;
    case 'model-clear':images.modelRef='';setItem('modelRef','');sync();toast('The next render will create a new model.');break;
  }
});
for(const [id,key] of [['age','age'],['complexion','complexion'],['hair','hair'],['setting','setting']])$('#'+id).addEventListener('change',e=>{state[key]=e.target.value;if(images.modelRef&&key!=='setting')toast('A saved model is in use, so its look is kept. Choose “Change” to apply this.');sync();});
$('#template').addEventListener('change',e=>{state.template=e.target.value;state.length=null;state.flare=null;sync();rebuild3D();});
$('#garment-text').addEventListener('input',e=>{state.garmentText=e.target.value;state.garmentAuto=false;save();clearTimeout(wordTimer);wordTimer=setTimeout(matchTemplate,700);});
$('#notes').addEventListener('input',e=>{state.notes=e.target.value;save();});
$('#check-renders').addEventListener('change',e=>{state.checkRenders=e.target.checked;sync();});
$('#auto-fix').addEventListener('change',e=>{state.autoFix=e.target.checked;sync();});
$('#compare').addEventListener('change',e=>{state.compare=e.target.checked;if(state.compare&&!state.compareSizes.length){const list=SIZES[state.bodyType],i=list.findIndex(s=>s.key===state.size);state.compareSizes=[list[Math.max(0,i-2)],list[Math.min(list.length-1,i+3)]].map(s=>s.key).filter(k=>k!==state.size);}sync();if(state.compare)toast('Tap sizes on the tape to add or remove them. The highlighted first size is the main one.');});
$('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog'))$('#dialog').close();});
wireUpload('sketch',addSketch);

// ---------- Start ----------
renderStatic();sync();matchTemplate(true);
Promise.all(['fabric','modelRef','renders',...SLOTS.map(s=>skKey(s,'sketch')),...SLOTS.map(s=>skKey(s,'marks')),...state.fabrics.map(f=>'fabric:'+f.id)].map(k=>getItem(k,k==='renders'?[]:''))).then(([fabric,modelRef,saved,...rest])=>{
  const sk=rest.slice(0,SLOTS.length),mk=rest.slice(SLOTS.length,SLOTS.length*2),photos=rest.slice(SLOTS.length*2);
  const ok=v=>typeof v==='string'&&/^data:image\/(jpeg|png|webp);base64,/.test(v);
  images.modelRef=ok(modelRef)?modelRef:'';
  SLOTS.forEach((s,i)=>{sketches[s]=ok(sk[i])?sk[i]:'';sketchMarks[s]=sketches[s]&&/^data:image\/png;base64,/.test(mk[i]||'')?mk[i]:'';});refreshMarked();
  state.fabrics.forEach((f,i)=>{if(ok(photos[i]))fabricPhotos[f.id]=photos[i];});
  // Older versions kept a single fabric photo; it becomes fabric A.
  if(ok(fabric)&&!fabricPhotos[state.fabrics[0].id]){fabricPhotos[state.fabrics[0].id]=fabric;setItem('fabric:'+state.fabrics[0].id,fabric);setItem('fabric','');}
  $('#fabric-list').dataset.key='';applyFabricTo3D();
  renders=Array.isArray(saved)?saved.filter(r=>r&&ok(r.image)).slice(0,MAX_RENDERS):[];
  renderSheet();showPhoto(renders[0]||null);sync();
});
if('serviceWorker' in navigator&&location.protocol==='https:'&&!Capacitor.isNativePlatform())navigator.serviceWorker.register('./sw.js').catch(()=>{});

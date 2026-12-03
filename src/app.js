import {Capacitor} from '@capacitor/core';
import {Share} from '@capacitor/share';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {SIZES,SYSTEMS,HEIGHTS,findSize,sizeLabel,sizeSummary,bodyFor} from './sizes.js';
import {buildBrief,FABRIC_KINDS,VIEW_LABELS,SETTING_LABELS,COMPLEXIONS,AGES,HAIR} from './brief.js';
import {PROVIDERS,renderPhoto,readImages} from './ai.js';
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
if(settings.reader==='google/gemini-2.5-flash')settings.reader='';
const images={sketch:'',fabric:'',modelRef:''};let renders=[],current=null,viewer=null,ViewerClass=null,controller=null,toastTimer,rebuildTimer,mode='photo';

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
  options($('#fabric-kind'),Object.entries(FABRIC_KINDS).map(([k,f])=>[k,f.label]),state.fabricKind);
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
  $('#fabric-kind').value=state.fabricKind;$('#fabric-drape').textContent=cap(FABRIC_KINDS[state.fabricKind].drape)+'.';
  $('#garment-text').value=state.garmentText;$('#notes').value=state.notes;$('#fabric-width').value=state.fabricWidth;$('#colour').value=state.colour;$('#colour-name').value=state.colourName;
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
  for(const [k,img,empty,drop] of [['sketch','#sketch-img','#sketch-empty','#sketch-drop'],['fabric','#fabric-img','#fabric-empty','#fabric-drop']]){
    $(img).hidden=!images[k];$(empty).hidden=!!images[k];$(drop).classList.toggle('has',!!images[k]);if(images[k])$(img).src=images[k];
  }
  $('#sketch-remove').hidden=!images.sketch;$('#fabric-scale').hidden=!images.fabric;$('#colour-row').hidden=!!images.fabric;
  $('#model-lock').hidden=!images.modelRef;if(images.modelRef)$('#model-ref').src=images.modelRef;
  const compat=GARMENTS[state.template].bodyType===body;
  $('#template-hint').textContent=compat?'The 3D preview uses the nearest of six basic shapes. The photo follows your sketch.':`The 3D figure only offers this shape on the ${body==='men'?'woman':'man'}, so it shows a ${body==='men'?'T-shirt':'dress'}. The photo still follows your sketch.`;
  // Render button
  const count=state.compare?selected.size:1,p=PROVIDERS[settings.provider];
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
  const g=GARMENTS[garment],kind=FABRIC_KINDS[state.fabricKind].engine,f=FABRICS[kind];
  return normaliseDesign({...ENGINE_DEFAULT,...body,garment,length:same&&state.length?state.length:g.length,flare:same&&state.flare!=null?state.flare:g.flare,ease:g.ease,fabric:kind,weight:f.weight,stretch:f.stretch,stiffness:f.stiffness,colour:state.colour,pattern:'solid',texture:images.fabric?'fabric':'',textureScale:Math.max(3,Math.min(150,state.fabricWidth))});
}
async function ensureViewer(){
  if(viewer)return viewer;
  $('#three-status').textContent='Loading the 3D fitting…';
  try{ViewerClass??=(await import('./engine/viewer.js')).Viewer;viewer=new ViewerClass($('#viewer'),engineDesign(),s=>$('#three-status').textContent=s+' · a quick drape check, not the final look');await applyFabricTo3D();viewer.view(state.view);}
  catch(e){console.error(e);$('#three-status').textContent='3D needs WebGL. Photo renders still work.';}
  return viewer;
}
async function applyFabricTo3D(){if(!viewer)return;if(images.fabric){const img=await loadImage(images.fabric),c=squareCanvas(img,512);viewer.setPhoto({id:'fabric',canvas:c,average:averageColour(c)});}else viewer.setPhoto(null);viewer.setAppearance(engineDesign());}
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
    const text=await readImages({...settings,onReader:rememberReader,prompt:readPrompt(state),images:[images.sketch],schema:SPEC_SCHEMA,signal});
    state.spec=parseSpec(text);
    if(!state.garmentText||state.garmentAuto){state.garmentText=state.spec.garment||state.garmentText;state.garmentAuto=true;$('#garment-text').value=state.garmentText;matchTemplate(true);}
  }catch(e){if(e.name==='AbortError'){specBusy=false;sync();throw e;}specError=e.message;}
  finally{specBusy=false;sync();}
}
$('#spec-list').addEventListener('input',e=>{const i=Number(e.target.dataset.i);if(!state.spec||!Number.isInteger(i)||!state.spec.details[i])return;const field=e.target.classList.contains('spec-part')?'part':'detail';state.spec.details[i][field]=e.target.value;$('#spec-list').dataset.key=JSON.stringify(state.spec.details);save();});
// Blank lines are left out of requests rather than removed while typing.
function rememberReader(m){settings.reader=m;saveSettings();toast(`Switched the sketch-reading model to ${m}, as the previous one has been retired.`);}
const activeSpec=()=>state.spec?{...state.spec,details:state.spec.details.filter(d=>d.detail.trim())}:null;

// ---------- Uploads ----------
async function addSketch(file){
  let img;try{img=await loadImage(file);}catch(e){toast(e.message);return;}
  images.sketch=toJpeg(fitCanvas(img,1024));setItem('sketch',images.sketch);state.spec=null;specError='';
  try{
    const small=fitCanvas(img,320),shape=describeShape(traceSketch(small.getContext('2d').getImageData(0,0,small.width,small.height)));
    const garment=templateFromText(state.garmentText)||classifyShape(shape),fit=fitSketch(shape,engineDesign(),garment);
    state.template=garment;state.length=fit.design.length;state.flare=fit.design.flare;
    if(!state.garmentText||state.garmentAuto){state.garmentText=GARMENTS[garment].name;state.garmentAuto=true;}
    toast(`Sketch added. Its outline reads as ${GARMENTS[garment].name.toLowerCase()} for the 3D preview.`);
  }catch{state.length=null;state.flare=null;const k=templateFromText(state.garmentText);if(k)state.template=k;toast('Sketch added. Its outline could not be traced for 3D, but photo renders will follow it.');}
  sync();rebuild3D();readSpec();
}
async function addFabric(file){
  let img;try{img=await loadImage(file);}catch(e){toast(e.message);return;}
  images.fabric=toJpeg(squareCanvas(img,1024),.9);setItem('fabric',images.fabric);
  sync();applyFabricTo3D();$('#fabric-width').focus();$('#fabric-width').select();
  toast('Fabric added. Enter how wide the photographed area is, in cm.');
}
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
        const spec=activeSpec();brief=buildBrief({...state,spec,size:key,sketch:images.sketch,fabric:images.fabric,modelRef:ref,fixes});
        const image=await shrink(await renderPhoto({...settings,prompt:brief.text,images:brief.images,signal:controller.signal}));
        let check=null;
        if(state.checkRenders&&spec?.details?.length){
          busy(true,'Checking the photo against your sketch, detail by detail…');
          try{check=parseCheck(await readImages({...settings,onReader:rememberReader,prompt:checkPrompt(spec,state.view),images:[images.sketch,toJpeg(fitCanvas(await loadImage(image),1024),.85)],schema:CHECK_SCHEMA,signal:controller.signal}),spec);}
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
      const r={id:uid(),batch,image,sizeKey:key,bodyType:state.bodyType,sizeText:sizeSummary(s,state.bodyType),measures:`${state.bodyType==='men'?'Chest':'Bust'} ${s.bust}, waist ${s.waist}, hips ${s.hips}, height ${brief.height.cm} cm`,view:state.view,garment:state.garmentText,fabric:`${FABRIC_KINDS[state.fabricKind].label}${images.fabric?`, your photo (${state.fabricWidth} cm)`:`, ${state.colourName}`}`,date:new Date().toISOString(),prompt:brief.text,provider:`${PROVIDERS[settings.provider].label}, ${settings.model||PROVIDERS[settings.provider].defaultModel}`,check:best.check,attempts};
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
function openSettings(){
  const p=settings.provider,models=PROVIDERS[p].models,model=settings.model||PROVIDERS[p].defaultModel,custom=!models.includes(model);
  dialog('Connect an AI service',`<form id="settings-form"><p>Photorealistic renders are made by an image AI using your own account. You pay the provider directly, usually a few pence per image.</p>
  <label class="field"><span>Service</span><select id="set-provider">${Object.entries(PROVIDERS).map(([k,v])=>`<option value="${k}"${k===p?' selected':''}>${v.label}</option>`).join('')}</select></label>
  <label class="field"><span>API key</span><input id="set-key" type="password" autocomplete="off" spellcheck="false" value="${esc(settings.key)}" placeholder="Paste your key"></label>
  <p class="hint" id="set-help">${esc(PROVIDERS[p].keyHelp)}</p>
  <label class="field"><span>Image model</span><select id="set-model">${models.map(m=>`<option${m===model?' selected':''}>${m}</option>`).join('')}<option value="__custom"${custom?' selected':''}>Other…</option></select></label>
  <label class="field" id="set-custom-wrap"${custom?'':' hidden'}><span>Model name</span><input id="set-custom" value="${custom?esc(model):''}" placeholder="exact model name"></label>
  <label class="field"><span>Sketch-reading model</span><input id="set-reader" list="reader-list" value="${esc(settings.reader||PROVIDERS[p].defaultReader)}" spellcheck="false"><datalist id="reader-list">${PROVIDERS[p].readers.map(m=>`<option value="${m}">`).join('')}</datalist></label>
  <p class="hint">Your key is kept only on this device. When you render, your sketch, fabric photo and the brief are sent to ${esc(PROVIDERS[p].label)} to make the image.</p>
  <div class="dlg-actions">${settings.key?'<button type="button" class="btn" id="set-forget">Forget key</button>':''}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
  $('#set-provider').onchange=()=>{settings.provider=$('#set-provider').value;settings.model='';settings.reader='';const k=$('#set-key').value;openSettings();$('#set-key').value=k;};
  $('#set-model').onchange=()=>{$('#set-custom-wrap').hidden=$('#set-model').value!=='__custom';};
  $('#settings-form').onsubmit=e=>{e.preventDefault();const m=$('#set-model').value;settings={provider:$('#set-provider').value,key:$('#set-key').value.trim(),model:m==='__custom'?$('#set-custom').value.trim():m,reader:$('#set-reader').value.trim()};saveSettings();$('#dialog').close();sync();if(settings.key&&images.sketch&&!state.spec)readSpec();toast(settings.key?`${PROVIDERS[settings.provider].label} connected. Add a sketch and render.`:'No key saved.');};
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
  if(d.shot){openShot(d.shot);return;}
  if(d.download){const r=renders.find(x=>x.id===d.download);if(r)download(r);return;}
  if(d.stage){const r=renders.find(x=>x.id===d.stage);if(r){showPhoto(r);setMode('photo');$('#dialog').close();$('#stage').scrollIntoView({behavior:'smooth'});}return;}
  if(d.lock){const r=renders.find(x=>x.id===d.lock);if(r){images.modelRef=toJpeg(fitCanvas(await loadImage(r.image),768),.85);setItem('modelRef',images.modelRef);$('#dialog').close();sync();toast('This model will be used for future renders.');}return;}
  if(d.delete){renders=renders.filter(x=>x.id!==d.delete);await setItem('renders',renders);if(current?.id===d.delete)showPhoto(renders[0]||null);renderSheet();sync();$('#dialog').close();toast('Render deleted.');return;}
  switch(b.id){
    case 'render':render();break;
    case 'cancel':controller?.abort();break;
    case 'open-settings':case 'dlg-settings':openSettings();break;
    case 'set-forget':settings.key='';saveSettings();$('#dialog').close();sync();toast('Key removed from this device.');break;
    case 'sketch-remove':images.sketch='';setItem('sketch','');state.length=null;state.flare=null;sync();rebuild3D();break;
    case 'fabric-remove':images.fabric='';setItem('fabric','');sync();applyFabricTo3D();break;
    case 'spec-read':readSpec();break;
    case 'spec-connect':openSettings();break;
    case 'spec-add':if(state.spec){state.spec.details.push({part:'Other',detail:''});$('#spec-list').dataset.key='';sync();$$('.spec-detail').at(-1)?.focus();}break;
    case 'model-clear':images.modelRef='';setItem('modelRef','');sync();toast('The next render will create a new model.');break;
  }
});
for(const [id,key] of [['age','age'],['complexion','complexion'],['hair','hair'],['setting','setting']])$('#'+id).addEventListener('change',e=>{state[key]=e.target.value;if(images.modelRef&&key!=='setting')toast('A saved model is in use, so its look is kept. Choose “Change” to apply this.');sync();});
$('#template').addEventListener('change',e=>{state.template=e.target.value;state.length=null;state.flare=null;sync();rebuild3D();});
$('#fabric-kind').addEventListener('change',e=>{state.fabricKind=e.target.value;sync();rebuild3D();});
$('#garment-text').addEventListener('input',e=>{state.garmentText=e.target.value;state.garmentAuto=false;save();clearTimeout(wordTimer);wordTimer=setTimeout(matchTemplate,700);});
$('#notes').addEventListener('input',e=>{state.notes=e.target.value;save();});
$('#colour-name').addEventListener('input',e=>{state.colourName=e.target.value;save();});
$('#colour').addEventListener('input',e=>{state.colour=e.target.value;save();viewer?.setAppearance(engineDesign());});
$('#fabric-width').addEventListener('change',e=>{state.fabricWidth=Math.max(3,Math.min(150,Math.round(Number(e.target.value)||20)));sync();viewer?.setAppearance(engineDesign());});
$('#check-renders').addEventListener('change',e=>{state.checkRenders=e.target.checked;sync();});
$('#auto-fix').addEventListener('change',e=>{state.autoFix=e.target.checked;sync();});
$('#compare').addEventListener('change',e=>{state.compare=e.target.checked;if(state.compare&&!state.compareSizes.length){const list=SIZES[state.bodyType],i=list.findIndex(s=>s.key===state.size);state.compareSizes=[list[Math.max(0,i-2)],list[Math.min(list.length-1,i+3)]].map(s=>s.key).filter(k=>k!==state.size);}sync();if(state.compare)toast('Tap sizes on the tape to add or remove them. The highlighted first size is the main one.');});
$('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog'))$('#dialog').close();});
wireUpload('sketch',addSketch);wireUpload('fabric',addFabric);

// ---------- Start ----------
renderStatic();sync();matchTemplate(true);
Promise.all(['sketch','fabric','modelRef','renders'].map(k=>getItem(k,k==='renders'?[]:''))).then(([sketch,fabric,modelRef,saved])=>{
  const ok=v=>typeof v==='string'&&/^data:image\/(jpeg|png|webp);base64,/.test(v);
  images.sketch=ok(sketch)?sketch:'';images.fabric=ok(fabric)?fabric:'';images.modelRef=ok(modelRef)?modelRef:'';
  renders=Array.isArray(saved)?saved.filter(r=>r&&ok(r.image)).slice(0,MAX_RENDERS):[];
  renderSheet();showPhoto(renders[0]||null);sync();
});
if('serviceWorker' in navigator&&location.protocol==='https:'&&!Capacitor.isNativePlatform())navigator.serviceWorker.register('./sw.js').catch(()=>{});

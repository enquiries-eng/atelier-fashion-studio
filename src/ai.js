// Photoreal rendering through the person's own AI account. Keys stay on the device
// and requests go straight from the device to the provider.
export const PROVIDERS={
  gemini:{label:'Google Gemini',keyHelp:'Create a key at aistudio.google.com → Get API key.',models:['gemini-nano-banana-2.1','gemini-3-pro-image','gemini-3.1-flash-image','gemini-2.5-flash-image'],defaultModel:'gemini-nano-banana-2.1',readers:['gemini-3.8-flash','gemini-3-pro','gemini-2.5-flash'],defaultReader:'gemini-3.8-flash'},
  custom:{label:'your AI service',keyHelp:'Use the API key, base address and model names your provider gives you. Most services follow the OpenAI or OpenRouter format.',models:[],defaultModel:'',readers:[],defaultReader:''},
  fal:{label:'fal.ai',keyHelp:'Create a key at fal.ai → Dashboard → Keys.',models:['fal-ai/gemini-25-flash-image/edit','fal-ai/nano-banana-pro/edit'],defaultModel:'fal-ai/gemini-25-flash-image/edit',readers:['google/gemini-3.8-flash','google/gemini-4-neon','anthropic/claude-sonnet-5.5','openai/gpt-6.2-sol'],defaultReader:'google/gemini-3.8-flash'}
};
const GEMINI='https://generativelanguage.googleapis.com/v1beta';

export class RenderError extends Error{constructor(message,status){super(message);this.status=status;}}
const split=dataUrl=>{const m=/^data:([^;]+);base64,(.*)$/.exec(dataUrl||'');if(!m)throw new RenderError('A reference image could not be read.');return {mime:m[1],data:m[2]};};

async function failure(res,provider){
  const label=PROVIDERS[provider].label,Label=label[0].toUpperCase()+label.slice(1);
  let detail='';try{const j=await res.json();detail=j.error?.message||j.detail?.[0]?.msg||j.detail||j.message||'';}catch{}
  if(typeof detail!=='string')detail=JSON.stringify(detail);
  if(res.status===401||res.status===403)return new RenderError(`${Label} rejected the API key. Check it in Settings.${detail?` (${detail})`:''}`,res.status);
  if(res.status===429)return new RenderError(`${Label} usage limit reached. Wait a minute or check billing on your account.`,429);
  return new RenderError(detail?`${Label}: ${detail}`:`${Label} returned an error (${res.status}).`,res.status);
}

// Finds the generated image in any of the response shapes Google has used.
export function geminiImage(json){
  if(json?.output_image?.data)return `data:${json.output_image.mime_type||'image/jpeg'};base64,${json.output_image.data}`;
  for(const step of json?.steps||[])if(step.type==='model_output')for(const c of step.content||[])if(c.type==='image'&&c.data)return `data:${c.mime_type||'image/jpeg'};base64,${c.data}`;
  for(const cand of json?.candidates||[])for(const part of cand.content?.parts||[]){const d=part.inlineData||part.inline_data;if(d?.data)return `data:${d.mimeType||d.mime_type||'image/png'};base64,${d.data}`;}
  return '';
}
function refusal(json){
  const text=json?.output_text||json?.candidates?.[0]?.content?.parts?.find(p=>p.text)?.text||'';
  const reason=json?.candidates?.[0]?.finishReason||json?.promptFeedback?.blockReason||'';
  return new RenderError(`No image came back${reason?` (${reason})`:''}.${text?` The model said: “${String(text).slice(0,240)}”`:''} Try rewording the notes or rendering again.`);
}

async function gemini({key,model,prompt,images,signal,fetchImpl}){
  const headers={'Content-Type':'application/json','x-goog-api-key':key};
  const res=await fetchImpl(`${GEMINI}/interactions`,{method:'POST',headers,signal,body:JSON.stringify({
    model,input:[{type:'text',text:prompt},...images.map(i=>{const {mime,data}=split(i);return {type:'image',mime_type:mime,data};})],
    response_format:{type:'image',mime_type:'image/jpeg',aspect_ratio:'3:4',image_size:'2K'}
  })});
  if(res.ok){const json=await res.json(),img=geminiImage(json);if(img)return img;throw refusal(json);}
  // Older keys/models only offer generateContent; try it once before reporting.
  if(res.status!==404&&res.status!==400)throw await failure(res,'gemini');
  const first=await failure(res,'gemini');
  const legacy=await fetchImpl(`${GEMINI}/models/${encodeURIComponent(model)}:generateContent`,{method:'POST',headers,signal,body:JSON.stringify({
    contents:[{role:'user',parts:[{text:prompt},...images.map(i=>{const {mime,data}=split(i);return {inline_data:{mime_type:mime,data}};})]}],
    generationConfig:{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio:'3:4'}}
  })});
  if(!legacy.ok)throw legacy.status===404?first:await failure(legacy,'gemini');
  const json=await legacy.json(),img=geminiImage(json);if(img)return img;throw refusal(json);
}

async function fal({key,model,prompt,images,signal,fetchImpl}){
  const res=await fetchImpl(`https://fal.run/${model.replace(/^\/+/,'')}`,{method:'POST',signal,headers:{'Content-Type':'application/json',Authorization:`Key ${key}`},body:JSON.stringify({prompt,image_urls:images,num_images:1,aspect_ratio:'3:4',output_format:'jpeg',sync_mode:true})});
  if(!res.ok)throw await failure(res,'fal');
  const json=await res.json(),url=json.images?.[0]?.url;
  if(!url)throw new RenderError('fal.ai returned no image. Try rendering again.');
  if(url.startsWith('data:'))return url;
  const blob=await (await fetchImpl(url,{signal})).blob();
  return await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});
}

export async function renderPhoto({provider,key,model,custom,prompt,images,signal,fetchImpl=globalThis.fetch.bind(globalThis)}){
  if(!PROVIDERS[provider])throw new RenderError('Choose an AI service in Settings.');
  if(!key)throw new RenderError('Add your API key in Settings to render photos.');
  if(provider==='custom'&&(!custom?.baseUrl||!custom?.imageModel))throw new RenderError('Enter your service\'s base address and photo model in AI settings.');
  try{return await (provider==='gemini'?gemini:provider==='fal'?fal:customRender)({key,model:model||PROVIDERS[provider].defaultModel,custom,prompt,images,signal,fetchImpl});}
  catch(e){if(e instanceof RenderError||e.name==='AbortError')throw e;throw new RenderError(`Couldn't reach ${PROVIDERS[provider].label}. Check your internet connection. (${e.message})`);}
}

// ---------- Reading images (sketch spec and render checks) ----------
export function geminiText(json){
  if(typeof json?.output_text==='string'&&json.output_text)return json.output_text;
  let out='';
  for(const step of json?.steps||[])if(step.type==='model_output')for(const c of step.content||[])if(c.type==='text'&&c.text)out+=c.text;
  if(out)return out;
  for(const part of json?.candidates?.[0]?.content?.parts||[])if(part.text&&!part.thought)out+=part.text;
  return out;
}
async function geminiRead({key,model,prompt,images,schema,signal,fetchImpl}){
  const headers={'Content-Type':'application/json','x-goog-api-key':key};
  const res=await fetchImpl(`${GEMINI}/interactions`,{method:'POST',headers,signal,body:JSON.stringify({
    model,input:[{type:'text',text:prompt},...images.map(i=>{const {mime,data}=split(i);return {type:'image',mime_type:mime,data};})],
    response_format:{type:'text',mime_type:'application/json',...(schema?{schema}:{})}
  })});
  if(res.ok){const t=geminiText(await res.json());if(t)return t;throw new RenderError('The AI gave an empty reply. Try again.');}
  if(res.status!==404&&res.status!==400)throw await failure(res,'gemini');
  const first=await failure(res,'gemini');
  const legacy=await fetchImpl(`${GEMINI}/models/${encodeURIComponent(model)}:generateContent`,{method:'POST',headers,signal,body:JSON.stringify({
    contents:[{role:'user',parts:[{text:prompt},...images.map(i=>{const {mime,data}=split(i);return {inline_data:{mime_type:mime,data}};})]}],
    generationConfig:{responseMimeType:'application/json',temperature:.2}
  })});
  if(!legacy.ok)throw legacy.status===404?first:await failure(legacy,'gemini');
  const t=geminiText(await legacy.json());if(t)return t;throw new RenderError('The AI gave an empty reply. Try again.');
}
// Some models must "think" before answering and reject requests with reasoning
// off; others don't support it. Start without and switch it on when required.
const NEEDS_REASONING=/reasoning[^.]*(mandatory|required|cannot be disabled|must be enabled)/i;
async function falRead({key,model,prompt,images,signal,fetchImpl}){
  const send=reasoning=>fetchImpl('https://fal.run/openrouter/router/vision',{method:'POST',signal,headers:{'Content-Type':'application/json',Authorization:`Key ${key}`},body:JSON.stringify({model,prompt,image_urls:images,temperature:.2,reasoning})});
  let res=await send(false);
  if(!res.ok){const err=await failure(res,'fal');if(!NEEDS_REASONING.test(err.message))throw err;res=await send(true);}
  if(!res.ok)throw await failure(res,'fal');
  const json=await res.json();if(json.output)return json.output;throw new RenderError('The AI gave an empty reply. Try again.');
}
// Models get retired; when the chosen one is gone, try the others in turn and
// report the one that worked so the app can remember it.
export const RETIRED=/no longer available|no provider|not (a )?valid model|model[^.]*(not found|does not exist|is not supported|deprecated)|unknown model|is not found for api version/i;
export async function readImages({provider,key,reader,custom,prompt,images,schema,signal,onReader,fetchImpl=globalThis.fetch.bind(globalThis)}){
  if(!PROVIDERS[provider])throw new RenderError('Choose an AI service in Settings.');
  if(!key)throw new RenderError('Add your API key in Settings so the AI can read your sketch.');
  if(provider==='custom'){
    if(!custom?.baseUrl||!custom?.readModel)throw new RenderError('Enter your service\'s base address and reading model in AI settings.');
    try{return await customRead({key,custom,prompt,images,signal,fetchImpl});}
    catch(e){if(e instanceof RenderError||e.name==='AbortError')throw e;throw new RenderError(`Couldn't reach your AI service. Check the base address and your connection. Some services block requests from websites; if so, use the Android app. (${e.message})`);}
  }
  const first=reader||PROVIDERS[provider].defaultReader,candidates=[first,...PROVIDERS[provider].readers.filter(m=>m!==first)];
  let lastError;
  for(const model of candidates){
    try{
      const text=await (provider==='gemini'?geminiRead:falRead)({key,model,prompt,images,schema,signal,fetchImpl});
      if(model!==first)onReader?.(model);
      return text;
    }catch(e){
      if(e.name==='AbortError')throw e;
      if(!(e instanceof RenderError))throw new RenderError(`Couldn't reach ${PROVIDERS[provider].label}. Check your internet connection. (${e.message})`);
      if(!RETIRED.test(e.message)&&e.status!==404)throw e;
      lastError=e;
    }
  }
  throw new RenderError(`None of the sketch-reading models are available on ${PROVIDERS[provider].label} right now. Open AI settings and enter a current model name. (${lastError?.message||''})`);
}

// ---------- Any OpenAI-compatible service (OpenAI, OpenRouter and many regional providers) ----------
export const CUSTOM_PRESETS={
  openai:{name:'OpenAI',baseUrl:'https://api.openai.com/v1',method:'images',imageModel:'gpt-image-2.5-sunburst',readModel:'',authHeader:''},
  openrouter:{name:'OpenRouter',baseUrl:'https://openrouter.ai/api/v1',method:'chat',imageModel:'',readModel:'google/gemini-3.8-flash',authHeader:''},
  other:{name:'',baseUrl:'',method:'chat',imageModel:'',readModel:'',authHeader:''}
};
const base=c=>String(c.baseUrl||'').trim().replace(/\/+$/,'');
function authHeaders(c,key){const h=String(c.authHeader||'').trim();return h&&h.toLowerCase()!=='authorization'?{[h]:key}:{Authorization:`Bearer ${key}`};}
const content=(prompt,images)=>[{type:'text',text:prompt},...images.map(url=>({type:'image_url',image_url:{url}}))];
function chatText(json){
  const c=json?.choices?.[0]?.message?.content;
  if(typeof c==='string')return c;
  if(Array.isArray(c))return c.map(p=>p.text||'').join('');
  return json?.output_text||'';
}
export function chatImage(json){
  const m=json?.choices?.[0]?.message;
  for(const img of m?.images||[]){const u=img.image_url?.url||img.imageUrl?.url||img.url;if(u)return u;}
  if(Array.isArray(m?.content))for(const p of m.content){const u=p.image_url?.url||p.imageUrl?.url;if(u)return u;if(p.type==='image'&&p.data)return `data:${p.mime_type||'image/png'};base64,${p.data}`;}
  const d=json?.data?.[0];if(d?.b64_json)return `data:image/png;base64,${d.b64_json}`;if(d?.url)return d.url;
  return '';
}
async function toDataUrl(url,fetchImpl,signal){
  if(url.startsWith('data:'))return url;
  const blob=await (await fetchImpl(url,{signal})).blob();
  return await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});
}
function dataUrlBlob(u){const {mime,data}=split(u),bin=atob(data),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return new Blob([bytes],{type:mime});}
async function customRender({key,custom,prompt,images,signal,fetchImpl}){
  let res;
  if(custom.method==='images'){
    const form=new FormData();form.append('model',custom.imageModel);form.append('prompt',prompt);form.append('n','1');form.append('size','1024x1536');
    images.forEach((u,i)=>form.append('image[]',dataUrlBlob(u),`reference-${i+1}.jpg`));
    res=await fetchImpl(`${base(custom)}/images/edits`,{method:'POST',signal,headers:authHeaders(custom,key),body:form});
  }else{
    res=await fetchImpl(`${base(custom)}/chat/completions`,{method:'POST',signal,headers:{'Content-Type':'application/json',...authHeaders(custom,key)},body:JSON.stringify({model:custom.imageModel,messages:[{role:'user',content:content(prompt,images)}],modalities:['image','text']})});
  }
  if(!res.ok)throw await failure(res,'custom');
  const json=await res.json(),url=chatImage(json);
  if(!url)throw new RenderError(`Your AI service replied without an image.${chatText(json)?` It said: “${chatText(json).slice(0,200)}”`:''} Check that the photo model can create images, and the photo method in AI settings.`);
  return await toDataUrl(url,fetchImpl,signal);
}
async function customRead({key,custom,prompt,images,signal,fetchImpl}){
  const res=await fetchImpl(`${base(custom)}/chat/completions`,{method:'POST',signal,headers:{'Content-Type':'application/json',...authHeaders(custom,key)},body:JSON.stringify({model:custom.readModel,messages:[{role:'user',content:content(prompt,images)}],temperature:.2})});
  if(!res.ok)throw await failure(res,'custom');
  const t=chatText(await res.json());if(t)return t;throw new RenderError('Your AI service gave an empty reply. Check the reading model can look at images.');
}
// Small request that checks the address, key and reading model work.
export async function testConnection(settings,fetchImpl){
  const reply=await readImages({...settings,prompt:'Reply with the single word OK.',images:[],fetchImpl});
  return String(reply).trim().slice(0,60);
}

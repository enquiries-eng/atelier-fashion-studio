// Photoreal rendering through the person's own AI account. Keys stay on the device
// and requests go straight from the device to the provider.
export const PROVIDERS={
  gemini:{label:'Google Gemini',keyHelp:'Create a key at aistudio.google.com → Get API key.',models:['gemini-nano-banana-2.1','gemini-3-pro-image','gemini-3.1-flash-image','gemini-2.5-flash-image'],defaultModel:'gemini-nano-banana-2.1',readers:['gemini-3.8-flash','gemini-3-pro','gemini-2.5-flash'],defaultReader:'gemini-3.8-flash'},
  fal:{label:'fal.ai',keyHelp:'Create a key at fal.ai → Dashboard → Keys.',models:['fal-ai/gemini-25-flash-image/edit','fal-ai/nano-banana-pro/edit'],defaultModel:'fal-ai/gemini-25-flash-image/edit',readers:['google/gemini-3.8-flash','google/gemini-4-neon','anthropic/claude-sonnet-5.5','openai/gpt-6.2-sol'],defaultReader:'google/gemini-3.8-flash'}
};
const GEMINI='https://generativelanguage.googleapis.com/v1beta';

export class RenderError extends Error{constructor(message,status){super(message);this.status=status;}}
const split=dataUrl=>{const m=/^data:([^;]+);base64,(.*)$/.exec(dataUrl||'');if(!m)throw new RenderError('A reference image could not be read.');return {mime:m[1],data:m[2]};};

async function failure(res,provider){
  let detail='';try{const j=await res.json();detail=j.error?.message||j.detail?.[0]?.msg||j.detail||j.message||'';}catch{}
  if(typeof detail!=='string')detail=JSON.stringify(detail);
  if(res.status===401||res.status===403)return new RenderError(`${PROVIDERS[provider].label} rejected the API key. Check it in Settings.${detail?` (${detail})`:''}`,res.status);
  if(res.status===429)return new RenderError(`${PROVIDERS[provider].label} usage limit reached. Wait a minute or check billing on your account.`,429);
  return new RenderError(detail?`${PROVIDERS[provider].label}: ${detail}`:`${PROVIDERS[provider].label} returned an error (${res.status}).`,res.status);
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

export async function renderPhoto({provider,key,model,prompt,images,signal,fetchImpl=globalThis.fetch.bind(globalThis)}){
  if(!PROVIDERS[provider])throw new RenderError('Choose an AI service in Settings.');
  if(!key)throw new RenderError('Add your API key in Settings to render photos.');
  try{return await (provider==='gemini'?gemini:fal)({key,model:model||PROVIDERS[provider].defaultModel,prompt,images,signal,fetchImpl});}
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
export async function readImages({provider,key,reader,prompt,images,schema,signal,onReader,fetchImpl=globalThis.fetch.bind(globalThis)}){
  if(!PROVIDERS[provider])throw new RenderError('Choose an AI service in Settings.');
  if(!key)throw new RenderError('Add your API key in Settings so the AI can read your sketch.');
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

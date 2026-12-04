import test from 'node:test';
import assert from 'node:assert/strict';
import {SIZES,findSize,sizeLabel,bodyFor,HEIGHTS} from '../src/sizes.js';
import {buildBrief} from '../src/brief.js';
import {renderPhoto,geminiImage} from '../src/ai.js';
import {Cloth} from '../src/engine/cloth.js';

const base={bodyType:'women',size:'w14',height:'regular',age:'30s',complexion:'olive',hair:'long dark',fabricKind:'satin',view:'front',setting:'studio',garmentText:'A-line midi dress',notes:'',colour:'#334455',colourName:'navy',sketch:'data:image/jpeg;base64,AAAA',fabric:'',fabricWidth:20,modelRef:''};

test('UK, US and EU women\'s sizes line up and grow steadily',()=>{
  const s=findSize('women','w14');assert.deepEqual([s.uk,s.us,s.eu],['14','10','42']);
  for(const list of [SIZES.women,SIZES.men])for(let i=1;i<list.length;i++)for(const k of ['bust','waist','hips'])assert.ok(list[i][k]>list[i-1][k]);
  assert.equal(sizeLabel(findSize('men','m40'),'EU'),'50 (M)');
});
test('every size and height gives a valid, stable 3D mannequin body',()=>{
  for(const type of ['women','men'])for(const size of SIZES[type])for(const h of Object.keys(HEIGHTS[type])){
    const body=bodyFor(type,size,h),cloth=new Cloth({garment:type==='men'?'tshirt':'aline',...body},24,16);
    for(let i=0;i<60;i++)cloth.step();assert.ok(cloth.positions.every(Number.isFinite),`${size.key} ${h}`);
  }
});
test('the photo brief states the size, measurements, sketch and fabric scale',()=>{
  const b=buildBrief({...base,fabric:'data:image/jpeg;base64,BBBB',fabricWidth:25});
  assert.equal(b.images.length,2);
  for(const t of ['UK 14 / US 10 / EU 42','bust 98 cm','waist 80 cm','hips 105 cm','168 cm','Image 1 is the designer','Image 2 is a photo of the actual fabric','25 cm wide','about 3 times','silk satin'])assert.ok(b.text.includes(t),t);
  const locked=buildBrief({...base,modelRef:'data:image/jpeg;base64,CCCC'});
  assert.ok(locked.text.startsWith('Create')&&locked.text.includes('Image 1 shows the model')&&locked.text.includes('Image 2 is the designer'));
  assert.ok(buildBrief({...base,bodyType:'men',size:'m42'}).text.includes('chest 107 cm'));
});
const reply=(status,body)=>({ok:status<300,status,json:async()=>body,blob:async()=>new Blob(['x'],{type:'image/jpeg'})});
test('Gemini renders are read from the Interactions API and the older format',async()=>{
  const calls=[];const ok=async(url,opts)=>{calls.push([url,JSON.parse(opts.body)]);return reply(200,{output_image:{data:'QUJD',mime_type:'image/jpeg'}});};
  assert.equal(await renderPhoto({provider:'gemini',key:'k',prompt:'p',images:['data:image/png;base64,Zm9v'],fetchImpl:ok}),'data:image/jpeg;base64,QUJD');
  assert.match(calls[0][0],/\/interactions$/);assert.deepEqual(calls[0][1].input[1],{type:'image',mime_type:'image/png',data:'Zm9v'});
  let n=0;const legacy=async()=>++n===1?reply(404,{error:{message:'not found'}}):reply(200,{candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:'WFla'}}]}}]});
  assert.equal(await renderPhoto({provider:'gemini',key:'k',prompt:'p',images:[],fetchImpl:legacy}),'data:image/png;base64,WFla');
  assert.equal(geminiImage({steps:[{type:'model_output',content:[{type:'text',text:'hi'},{type:'image',data:'Rk9P'}]}]}),'data:image/jpeg;base64,Rk9P');
});
test('clear messages for a bad key, limits and refusals',async()=>{
  await assert.rejects(renderPhoto({provider:'gemini',key:'',prompt:'p',images:[]}),/Add your API key/);
  await assert.rejects(renderPhoto({provider:'gemini',key:'k',prompt:'p',images:[],fetchImpl:async()=>reply(403,{error:{message:'API key not valid'}})}),/rejected the API key/);
  await assert.rejects(renderPhoto({provider:'fal',key:'k',prompt:'p',images:[],fetchImpl:async()=>reply(429,{})}),/usage limit/);
  await assert.rejects(renderPhoto({provider:'gemini',key:'k',prompt:'p',images:[],fetchImpl:async()=>reply(200,{output_text:'I cannot do that'})}),/No image came back.*I cannot do that/);
  await assert.rejects(renderPhoto({provider:'fal',key:'k',prompt:'p',images:[],fetchImpl:async()=>{throw new TypeError('Failed to fetch');}}),/Couldn't reach fal.ai/);
});
test('fal.ai sends the key, references and returns the image',async()=>{
  let sent;const f=async(url,opts)=>{sent=[url,opts];return reply(200,{images:[{url:'data:image/jpeg;base64,T0s='}]});};
  assert.equal(await renderPhoto({provider:'fal',key:'abc',prompt:'p',images:['data:image/jpeg;base64,AA=='],fetchImpl:f}),'data:image/jpeg;base64,T0s=');
  assert.equal(sent[0],'https://fal.run/fal-ai/gemini-25-flash-image/edit');assert.equal(sent[1].headers.Authorization,'Key abc');
  assert.deepEqual(JSON.parse(sent[1].body).image_urls,['data:image/jpeg;base64,AA==']);
});
import {templateFromText} from '../src/garment-words.js';
import {GARMENTS} from '../src/engine/design.js';
test('typed garment names choose the 3D shape',()=>{
  for(const [t,k] of [['a ball gown','ballgown'],['Strapless bridal gown','ballgown'],['A-line midi dress','aline'],['pencil skirt','skirt'],['silk slip dress','column'],['wide-leg trousers','trousers'],['oversized tee','tshirt'],['something new','']])assert.equal(templateFromText(t),k,t);
});
test('the ball gown keeps a full skirt, a fitted bodice and stays stable',()=>{
  const body=bodyFor('women',findSize('women','w12'),'regular'),g=GARMENTS.ballgown;
  const cloth=new Cloth({garment:'ballgown',...body,length:g.length,flare:g.flare,ease:g.ease},48,30);
  for(let i=0;i<300;i++)cloth.step();
  const p=cloth.positions;let hemWidth=0,minY=Infinity;
  for(let i=0;i<p.length;i+=3){minY=Math.min(minY,p[i+1]);}
  for(let i=0;i<p.length;i+=3)if(p[i+1]<minY+.08)hemWidth=Math.max(hemWidth,Math.abs(p[i]));
  assert.ok(p.every(Number.isFinite));assert.ok(hemWidth>.45,`hem half-width ${hemWidth.toFixed(2)} m`);
  assert.ok(minY<.15,'reaches the floor');assert.ok(cloth.maxStretch()<1.6);
});
import {readPrompt,parseSpec,checkPrompt,parseCheck} from '../src/spec.js';
import {readImages} from '../src/ai.js';
const SPEC={garment:'strapless ball gown',summary:'A full gown.',details:[{part:'Neckline',detail:'straight strapless neckline with beaded trim'},{part:'Waist',detail:'small bow at centre front waist'},{part:'Skirt',detail:'cascading ruffle down the wearer\'s left side'},{part:'Back',detail:'lace-up back'}]};
test('sketch readings are parsed safely, even wrapped in code fences',()=>{
  const s=parseSpec('```json\n'+JSON.stringify({...SPEC,details:[...SPEC.details,{part:'',detail:'  '},{detail:'pleated tulle overlay'}]})+'\n```');
  assert.equal(s.details.length,5);assert.equal(s.details[4].part,'Other');assert.equal(s.garment,'strapless ball gown');
  assert.throws(()=>parseSpec('{"details":[]}'),/could not pick out/);assert.throws(()=>parseSpec('no json here'),/could not be read/);
  assert.ok(readPrompt({garmentText:'a ball gown',notes:'side zip'}).includes('Designer\'s notes (these are true even if not visible): side zip'));
});
test('the photo brief lists every checked detail and any fixes',()=>{
  const b=buildBrief({...base,spec:SPEC,fixes:['Waist: small bow at centre front waist']});
  for(const t of ['1. Neckline: straight strapless neckline with beaded trim','4. Back: lace-up back','technical drawing to copy','IMPORTANT: a previous attempt left out or changed these details','small bow'])assert.ok(b.text.includes(t),t);
});
test('photo checks report missing, hidden and added details',()=>{
  assert.ok(checkPrompt(SPEC,'front').includes('3. Skirt: cascading ruffle'));
  const c=parseCheck(JSON.stringify({items:[{n:1,status:'present'},{n:2,status:'missing',note:'no bow'},{n:3,status:'present'},{n:4,status:'hidden'},{n:9,status:'missing'}],extras:['added straps']}),SPEC);
  assert.equal(c.present,2);assert.deepEqual(c.missing,['Waist: small bow at centre front waist (no bow)']);assert.equal(c.hidden.length,1);assert.deepEqual(c.extras,['added straps']);
});
test('sketch reading calls Gemini for JSON and fal.ai vision for text',async()=>{
  let sent;const g=async(url,o)=>{sent=[url,JSON.parse(o.body)];return reply(200,{output_text:JSON.stringify(SPEC)});};
  assert.equal(parseSpec(await readImages({provider:'gemini',key:'k',prompt:'p',images:['data:image/jpeg;base64,AA=='],schema:{type:'object'},fetchImpl:g})).details.length,4);
  assert.equal(sent[1].model,'gemini-3.8-flash');assert.deepEqual(sent[1].response_format,{type:'text',mime_type:'application/json',schema:{type:'object'}});
  const f=async(url,o)=>{sent=[url,JSON.parse(o.body)];return reply(200,{output:'{"garment":"g","details":[{"part":"Hem","detail":"scalloped"}]}'});};
  assert.equal(parseSpec(await readImages({provider:'fal',key:'k',prompt:'p',images:['data:image/jpeg;base64,AA=='],fetchImpl:f})).details[0].detail,'scalloped');
  assert.equal(sent[0],'https://fal.run/openrouter/router/vision');assert.equal(sent[1].model,'google/gemini-3.8-flash');
});
test('a retired reading model is skipped and the working one remembered',async()=>{
  const tried=[];let remembered='';
  const f=async(url,o)=>{const m=JSON.parse(o.body).model;tried.push(m);return m==='google/gemini-2.5-flash'?reply(400,{detail:'google/gemini-2.5-flash is no longer available on OpenRouter: no provider serves this model anymore.'}):reply(200,{output:'{"garment":"g","details":[{"part":"Hem","detail":"scalloped"}]}'});};
  await readImages({provider:'fal',key:'k',reader:'google/gemini-2.5-flash',prompt:'p',images:[],onReader:m=>remembered=m,fetchImpl:f});
  assert.deepEqual(tried,['google/gemini-2.5-flash','google/gemini-3.8-flash']);assert.equal(remembered,'google/gemini-3.8-flash');
  await assert.rejects(readImages({provider:'fal',key:'k',prompt:'p',images:[],fetchImpl:async()=>reply(401,{detail:'bad key'})}),/rejected the API key/);
});
test('reading switches reasoning on when a model insists on it',async()=>{
  const flags=[];const f=async(url,o)=>{const r=JSON.parse(o.body).reasoning;flags.push(r);return r?reply(200,{output:'{"garment":"g","details":[{"part":"Hem","detail":"scalloped"}]}'}):reply(400,{detail:'Reasoning is mandatory for this endpoint and cannot be disabled.'});};
  assert.equal(parseSpec(await readImages({provider:'fal',key:'k',prompt:'p',images:[],fetchImpl:f})).details[0].detail,'scalloped');
  assert.deepEqual(flags,[false,true]);
});
import {chatImage,testConnection} from '../src/ai.js';
test('several fabrics and the marked sketch are described in the brief',()=>{
  const fabrics=[{name:'Ivory satin',use:'',kind:'satin',width:20,colour:'#eeeeee',colourName:'ivory',image:'data:image/jpeg;base64,FA=='},{name:'Black velvet',use:'bust darts and side panels',kind:'velvet',width:20,colour:'#111111',colourName:'black',image:'',marked:true},{name:'Gold lace',use:'neckline trim',kind:'chiffon',width:15,colour:'#c9a227',colourName:'gold',image:'data:image/jpeg;base64,FC==',marked:false}];
  const b=buildBrief({...base,fabrics,marked:'data:image/jpeg;base64,MK=='});
  assert.deepEqual(b.images,['data:image/jpeg;base64,AAAA','data:image/jpeg;base64,MK==','data:image/jpeg;base64,FA==','data:image/jpeg;base64,FC==']);
  for(const t of ['Image 2 is the same sketch with coloured markings','pink = fabric B (Black velvet)','Unmarked areas are fabric A','uses 3 different fabrics','Fabric A (Ivory satin): used for everything not given to another fabric','Fabric B (Black velvet): used for bust darts and side panels, marked in pink','Colour: black','Fabric C (Gold lace): used for neckline trim.','Image 4 is a photo of this fabric','15 cm wide','velvet:'])assert.ok(b.text.includes(t),t);
  assert.ok(!b.text.includes('blue = fabric C'),'unmarked fabrics are left out of the legend');
  const noMarks=buildBrief({...base,fabrics:fabrics.map(f=>({...f,marked:false})),marked:'data:image/jpeg;base64,MK=='});
  assert.ok(!noMarks.text.includes('coloured markings'));
});
test('another OpenAI-compatible service: chat-style and image-edit photos, and reading',async()=>{
  const custom={name:'Acme AI',baseUrl:'https://api.acme.example/v1/',method:'chat',imageModel:'acme-image',readModel:'acme-vision',authHeader:''};
  let sent;const chat=async(url,o)=>{sent=[url,o];return reply(200,{choices:[{message:{content:'Here you go',images:[{type:'image_url',image_url:{url:'data:image/png;base64,UE5H'}}]}}]});};
  assert.equal(await renderPhoto({provider:'custom',key:'sk',custom,prompt:'p',images:['data:image/jpeg;base64,AA=='],fetchImpl:chat}),'data:image/png;base64,UE5H');
  const body=JSON.parse(sent[1].body);assert.equal(sent[0],'https://api.acme.example/v1/chat/completions');assert.equal(sent[1].headers.Authorization,'Bearer sk');
  assert.deepEqual(body.modalities,['image','text']);assert.equal(body.messages[0].content[1].image_url.url,'data:image/jpeg;base64,AA==');
  const edits=async(url,o)=>{sent=[url,o];return reply(200,{data:[{b64_json:'SU1H'}]});};
  assert.equal(await renderPhoto({provider:'custom',key:'sk',custom:{...custom,method:'images',authHeader:'api-key'},prompt:'p',images:['data:image/jpeg;base64,AA=='],fetchImpl:edits}),'data:image/png;base64,SU1H');
  assert.equal(sent[0],'https://api.acme.example/v1/images/edits');assert.equal(sent[1].headers['api-key'],'sk');assert.ok(sent[1].body instanceof FormData);assert.equal(sent[1].body.getAll('image[]').length,1);
  const read=async(url,o)=>{sent=[url,JSON.parse(o.body)];return reply(200,{choices:[{message:{content:'OK'}}]});};
  assert.equal(await testConnection({provider:'custom',key:'sk',custom},read),'OK');assert.equal(sent[1].model,'acme-vision');
  await assert.rejects(renderPhoto({provider:'custom',key:'sk',custom:{...custom,imageModel:''},prompt:'p',images:[]}),/photo model/);
  await assert.rejects(renderPhoto({provider:'custom',key:'sk',custom,prompt:'p',images:[],fetchImpl:async()=>reply(200,{choices:[{message:{content:'I can only write text'}}]})}),/without an image.*only write text/);
  assert.equal(chatImage({choices:[{message:{images:[{imageUrl:{url:'data:x'}}]}}]}),'data:x');
});
test('front, back and three-quarter sketches are labelled and the matching one leads',()=>{
  const sketches=[{view:'front',image:'data:image/jpeg;base64,RlI='},{view:'back',image:'data:image/jpeg;base64,QkE='},{view:'threequarter',image:'data:image/jpeg;base64,VFE='}];
  const b=buildBrief({...base,sketch:'',sketches,view:'back',markedSketches:[{view:'back',image:'data:image/jpeg;base64,TUs=',used:[1]}],fabrics:[{name:'Satin',kind:'satin',width:20,colour:'#fff',colourName:'ivory',image:''},{name:'Velvet',use:'back panel',kind:'velvet',width:20,colour:'#000',colourName:'black',image:'',marked:true}]});
  assert.deepEqual(b.images.slice(0,4),['data:image/jpeg;base64,RlI=','data:image/jpeg;base64,QkE=','data:image/jpeg;base64,VFE=','data:image/jpeg;base64,TUs=']);
  for(const t of ['drawn the same garment from 3 angles: Image 1 shows the front view; Image 2 shows the back view; Image 3 shows the three-quarter view','This photo is from the back, so follow the back view sketch most closely','Image 4 is the back view sketch with coloured markings','pink = fabric B (Velvet)'])assert.ok(b.text.includes(t),t);
  assert.ok(buildBrief({...base,sketch:'',sketches,view:'walking'}).text.includes('follow the front view sketch most closely'));
  assert.ok(buildBrief({...base,sketch:'',sketches:[{view:'side',image:'data:image/jpeg;base64,U0k='}]}).text.includes('sketch of the garment, seen from the side view'));
  assert.ok(readPrompt({},['front','back']).includes('image 1 is the front view, image 2 is the back view'));
  assert.ok(checkPrompt(SPEC,'back',['front','back']).startsWith('Images 1 to 2 are the designer\'s sketches of one garment (1: front view, 2: back view). Image 3 is a photograph'));
});

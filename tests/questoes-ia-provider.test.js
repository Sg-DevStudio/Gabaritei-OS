const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const credential={freeOnly:true,model:'gemini-3.5-flash-lite',apiKey:'synthetic-private-key-for-test'};
function provider(response){
 const requests=[];
 const c={crypto:globalThis.crypto,TextEncoder:globalThis.TextEncoder,btoa:globalThis.btoa,setTimeout:fn=>{queueMicrotask(fn);return 0;},clearTimeout(){},window:{GabariteiIAConfig:{freeOnly:true},QuestoesIA:{prompt:()=> 'prompt'}},
  fetch:async(url,options)=>{requests.push({url,options});return (typeof response==='function'?response(requests.length):response)||{ok:true,json:async()=>({candidates:[{content:{parts:[{thought:true,text:'omit'},{text:'{"questoes":'},{text:'[]}'}]}}]})};}};
 const source=fs.readFileSync(path.join(__dirname,'../js/questoes-ia-provider.js'),'utf8').replaceAll('export async function','async function').replaceAll('export function','function');
 vm.runInNewContext(source+'\nthis.gerar=gerar;this.solicitar=solicitar;this.gerarPkceOpenRouter=gerarPkceOpenRouter;this.montarUrlOAuthOpenRouter=montarUrlOAuthOpenRouter;this.trocarCodigoOAuthOpenRouter=trocarCodigoOAuthOpenRouter;',c);return {c,requests};
}
test('personal credential stays in its header and the free model is fixed',async()=>{
 const h=provider(),controller=new AbortController();
 assert.equal(await h.c.gerar({quantidade:10},[{text:'material'}],controller.signal,null,credential),'{"questoes":[]}');
 const {url,options}=h.requests[0];assert.match(url,/gemini-3\.5-flash-lite:generateContent$/);
 assert.equal(options.headers['x-goog-api-key'],credential.apiKey);
 assert.equal(url.includes(credential.apiKey),false);assert.equal(options.body.includes(credential.apiKey),false);
 assert.equal(options.signal,controller.signal);
 const body=JSON.parse(options.body);assert.equal(body.generationConfig.maxOutputTokens,6000);assert.equal(body.contents[0].parts[1].text,'material');
});
test('missing, paid or mismatched configuration cannot start a request',async()=>{
 const h=provider();for(const config of [null,{...credential,freeOnly:false},{...credential,model:'other-model'}])await assert.rejects(h.c.gerar({},[],null,null,config),/gratuita/);
 h.c.window.GabariteiIAConfig.freeOnly=false;await assert.rejects(h.c.gerar({},[],null,null,credential),/gratuita/);assert.equal(h.requests.length,0);
});
test('pre-cancelled operation never starts inference',async()=>{
 const h=provider(),controller=new AbortController();controller.abort();await assert.rejects(h.c.gerar({},[],controller.signal,null,credential),/timeout/);assert.equal(h.requests.length,0);
});
test('quota errors stay explicit and redact any echoed private key',async()=>{
 const h=provider({ok:false,status:429,json:async()=>({error:{message:'Quota exceeded '+credential.apiKey}})});
 await assert.rejects(h.c.gerar({},[],null,null,credential),error=>error.message.includes('HTTP 429')&&!error.message.includes(credential.apiKey));
});
test('empty model response is rejected',async()=>{
 const h=provider({ok:true,json:async()=>({candidates:[]})});await assert.rejects(h.c.gerar({},[],null,null,credential),/não retornou/);
});

test('a temporary 503 is retried once, whereas quota is never retried',async()=>{
 const h=provider(n=>n===1?{status:503,ok:false}:{ok:true,json:async()=>({candidates:[{content:{parts:[{text:'ok'}]}}]})});
 assert.equal(await h.c.gerar({},[],null,null,credential),'ok');assert.equal(h.requests.length,2);
 const quota=provider({ok:false,status:429,json:async()=>({error:{message:'Quota'}})});await assert.rejects(quota.c.gerar({},[],null,null,credential),/429/);assert.equal(quota.requests.length,1);
});

test('parecer estruturado envia schema e sinaliza resposta truncada',async()=>{
 const h=provider();const schema={type:'OBJECT',properties:{texto:{type:'STRING'}},required:['texto']};
 await h.c.solicitar('transcrever',[],null,null,credential,12000,schema);
 const config=JSON.parse(h.requests[0].options.body).generationConfig;assert.deepEqual(config.responseSchema,schema);assert.equal(config.maxOutputTokens,12000);
 const truncated=provider({ok:true,json:async()=>({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'{"incompleto":'}]}}]})});
 await assert.rejects(truncated.c.gerar({},[],null,null,credential),/limite de geração/);
});

test('modelo pessoal permitido muda o destino sem expor a chave',async()=>{
 const h=provider();h.c.window.GabariteiIAConfig.personalModels=[credential.model,'gemini-3.8-flash'];
 await h.c.gerar({quantidade:1},[],null,null,{...credential,model:'gemini-3.8-flash'});
 assert.match(h.requests[0].url,/gemini-3\.8-flash:generateContent$/);assert.equal(h.requests[0].url.includes(credential.apiKey),false);
});

const groqCredential={provider:'groq',freeOnly:true,model:'openai/gpt-oss-120b',apiKey:'gsk_'+'x'.repeat(40)};
function groq(response){const h=provider(response||{ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]})});h.c.window.GabariteiIAConfig.groqModel=groqCredential.model;return h;}
test('Groq envia chave somente no header, JSON e modelo explícito',async()=>{
 const h=groq();assert.equal(await h.c.solicitar('JSON', [{text:'Material'}],null,null,groqCredential,12000),'{"ok":true}');
 const r=h.requests[0],body=JSON.parse(r.options.body);assert.equal(r.url,'https://api.groq.com/openai/v1/chat/completions');assert.equal(r.options.headers.Authorization,'Bearer '+groqCredential.apiKey);
 assert.equal(body.response_format.type,'json_object');assert.equal(body.model,groqCredential.model);assert.ok(body.max_completion_tokens<=3500);assert.ok(!r.options.body.includes(groqCredential.apiKey));
});
test('Groq rejeita PDF e material grande sem enviar ou cortar o original',async()=>{
 const h=groq();await assert.rejects(h.c.solicitar('JSON',[{inlineData:{mimeType:'application/pdf',data:'YWJj'}}],null,null,groqCredential),/PDF/);
 await assert.rejects(h.c.solicitar('JSON',[{text:'a'.repeat(20000)}],null,null,groqCredential),/Nenhum texto foi cortado/);assert.equal(h.requests.length,0);
});
test('Groq não aceita modelo arbitrário, flag paga ou chave inválida',async()=>{
 const h=groq();for(const c of [{...groqCredential,freeOnly:false},{...groqCredential,model:'other'},{...groqCredential,apiKey:'bad'}])await assert.rejects(h.c.solicitar('JSON',[],null,null,c),/Configure/);assert.equal(h.requests.length,0);
});
test('erro de cota Groq oculta a chave e não troca de provedor',async()=>{
 const h=groq({ok:false,status:429,json:async()=>({error:{message:'quota '+groqCredential.apiKey}})});
 await assert.rejects(h.c.solicitar('JSON',[],null,null,groqCredential),e=>e.message.includes('Groq HTTP 429')&&!e.message.includes(groqCredential.apiKey));assert.equal(h.requests.length,1);
});
test('Groq rejeita resposta truncada e respeita cancelamento antes da chamada',async()=>{
 const h=groq({ok:true,json:async()=>({choices:[{finish_reason:'length',message:{content:'{}'}}]})});await assert.rejects(h.c.solicitar('JSON',[],null,null,groqCredential),/incompleta/);
 const c=new AbortController();c.abort();const clean=groq();await assert.rejects(clean.c.solicitar('JSON',[],c.signal,null,groqCredential),/cancelada/);assert.equal(clean.requests.length,0);
});
test('Groq informa a pausa entre chamadas gratuitas',async()=>{
 const h=groq(),status=[];await h.c.solicitar('JSON',[],null,null,groqCredential);await h.c.solicitar('JSON',[],null,t=>status.push(t),groqCredential);assert.ok(status.some(t=>t.includes('aguardando a janela')));assert.equal(h.requests.length,2);
});

test('Groq aceita múltiplos modelos gratuitos e aplica reasoning_effort apenas em gpt-oss',async()=>{
 const h=groq();
 h.c.window.GabariteiIAConfig.groqModels=['openai/gpt-oss-120b','qwen/qwen3.8-27b','openai/gpt-oss-20b'];
 await h.c.solicitar('JSON',[{text:'Material'}],null,null,{...groqCredential,model:'qwen/qwen3.8-27b'},4000);
 const qwenBody=JSON.parse(h.requests[0].options.body);
 assert.equal(qwenBody.model,'qwen/qwen3.8-27b');
 assert.equal('reasoning_effort' in qwenBody,false);
 await h.c.solicitar('JSON',[{text:'Material'}],null,null,{...groqCredential,model:'openai/gpt-oss-20b'},4000);
 const ossBody=JSON.parse(h.requests[1].options.body);
 assert.equal(ossBody.model,'openai/gpt-oss-20b');
 assert.equal(ossBody.reasoning_effort,'low');
});

const openrouterCredential={provider:'openrouter',freeOnly:true,model:'google/gemma-4-31b-it:free',apiKey:'sk-or-v1-'+'a'.repeat(40)};
function openrouter(response){
 const h=provider(response||{ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'```json\n{"ok":true}\n```'}}]})});
 h.c.window.GabariteiIAConfig.openrouterModels=['google/gemma-4-31b-it:free','nvidia/nemotron-3.5-super-vl:free','meta/muse-ember-1.1:free','nvidia/nemotron-3-ultra-550b-a55b:free','z-ai/glm-5.3:free'];
 h.c.window.GabariteiIAConfig.openrouterVisionModels=['google/gemma-4-31b-it:free','nvidia/nemotron-3.5-super-vl:free','meta/muse-ember-1.1:free'];
 h.c.window.GabariteiIAConfig.openrouterPdfModels=['meta/muse-ember-1.1:free'];
 return h;
}
test('OpenRouter envia chave no header, exige :free e limpa cerca markdown JSON',async()=>{
 const h=openrouter();
 const res=await h.c.solicitar('JSON',[{text:'Material'}],null,null,openrouterCredential,6000);
 assert.equal(res,'{"ok":true}');
 const r=h.requests[0],body=JSON.parse(r.options.body);
 assert.equal(r.url,'https://openrouter.ai/api/v1/chat/completions');
 assert.equal(r.options.headers.Authorization,'Bearer '+openrouterCredential.apiKey);
 assert.equal(r.options.headers['X-Title'],'Gabaritei OS');
 assert.equal(body.model,openrouterCredential.model);
 assert.ok(!r.options.body.includes(openrouterCredential.apiKey));
});
test('OpenRouter suporta visão para fotos e PDF apenas nos modelos compatíveis',async()=>{
 const h=openrouter();
 await h.c.solicitar('Transcreva',[{inlineData:{mimeType:'image/jpeg',data:'YWJj'}}],null,null,openrouterCredential,6000);
 const imgBody=JSON.parse(h.requests[0].options.body);
 assert.equal(imgBody.messages[0].content[1].type,'image_url');
 assert.equal(imgBody.messages[0].content[1].image_url.url,'data:image/jpeg;base64,YWJj');
 await assert.rejects(h.c.solicitar('Transcreva',[{inlineData:{mimeType:'image/jpeg',data:'YWJj'}}],null,null,{...openrouterCredential,model:'z-ai/glm-5.3:free'}),/apenas texto/);
 await assert.rejects(h.c.solicitar('Gere',[{inlineData:{mimeType:'application/pdf',data:'YWJj'}}],null,null,openrouterCredential),/não lê PDF/);
 await h.c.solicitar('Gere',[{inlineData:{mimeType:'application/pdf',data:'YWJj'}}],null,null,{...openrouterCredential,model:'meta/muse-ember-1.1:free'},6000);
 const pdfBody=JSON.parse(h.requests[1].options.body);
 assert.equal(pdfBody.messages[0].content[1].type,'file');
 assert.equal(pdfBody.messages[0].content[1].file.file_data,'data:application/pdf;base64,YWJj');
});
test('OpenRouter bloqueia modelo pago ou chave inválida, oculta chave em erro e retenta apenas 503',async()=>{
 const h=openrouter();
 for(const bad of [{...openrouterCredential,freeOnly:false},{...openrouterCredential,model:'openai/gpt-4o'},{...openrouterCredential,apiKey:'bad'}]){
  await assert.rejects(h.c.solicitar('JSON',[],null,null,bad),/OpenRouter/);
 }
 assert.equal(h.requests.length,0);
 const quota=openrouter({ok:false,status:429,json:async()=>({error:{message:'rate limit '+openrouterCredential.apiKey}})});
 await assert.rejects(quota.c.solicitar('JSON',[],null,null,openrouterCredential),e=>e.message.includes('OpenRouter HTTP 429')&&!e.message.includes(openrouterCredential.apiKey));
 assert.equal(quota.requests.length,1);
 const retry=openrouter(n=>n===1?{ok:false,status:503}:{ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]})});
 assert.equal(await retry.c.solicitar('JSON',[],null,null,openrouterCredential),'{"ok":true}');
 assert.equal(retry.requests.length,2);
 const truncated=openrouter({ok:true,json:async()=>({choices:[{finish_reason:'length',message:{content:'{}'}}]})});
 await assert.rejects(truncated.c.solicitar('JSON',[],null,null,openrouterCredential),/incompleta/);
});
test('OAuth PKCE do OpenRouter gera desafio S256 válido e monta URL oficial',async()=>{
 const h=openrouter();
 const {codeVerifier,codeChallenge}=await h.c.gerarPkceOpenRouter();
 assert.match(codeVerifier,/^[A-Za-z0-9_-]{43}$/);
 assert.match(codeChallenge,/^[A-Za-z0-9_-]{43}$/);
 assert.notEqual(codeVerifier,codeChallenge);
 const url=h.c.montarUrlOAuthOpenRouter('https://sg-devstudio.github.io/Gabaritei-OS/',codeChallenge);
 const parsed=new URL(url);
 assert.equal(parsed.origin,'https://openrouter.ai');
 assert.equal(parsed.pathname,'/auth');
 assert.equal(parsed.searchParams.get('callback_url'),'https://sg-devstudio.github.io/Gabaritei-OS/');
 assert.equal(parsed.searchParams.get('code_challenge'),codeChallenge);
 assert.equal(parsed.searchParams.get('code_challenge_method'),'S256');
});
test('troca de código OAuth do OpenRouter valida chave retornada e oculta verifier em erro',async()=>{
 const expectedKey='sk-or-v1-'+'z'.repeat(40);
 const okHost=openrouter({ok:true,json:async()=>({key:expectedKey})});
 const key=await okHost.c.trocarCodigoOAuthOpenRouter('auth_code_123','secret_verifier_123456789012345678901234567890');
 assert.equal(key,expectedKey);
 assert.equal(okHost.requests[0].url,'https://openrouter.ai/api/v1/auth/keys');
 const body=JSON.parse(okHost.requests[0].options.body);
 assert.equal(body.code,'auth_code_123');
 assert.equal(body.code_challenge_method,'S256');
 const badKey=openrouter({ok:true,json:async()=>({key:'invalid'})});
 await assert.rejects(badKey.c.trocarCodigoOAuthOpenRouter('c','v'),/chave válida/);
 const errHost=openrouter({ok:false,status:400,json:async()=>({error:{message:'bad secret_verifier_123'}})});
 await assert.rejects(errHost.c.trocarCodigoOAuthOpenRouter('c','secret_verifier_123'),e=>e.message.includes('HTTP 400')&&!e.message.includes('secret_verifier_123'));
});
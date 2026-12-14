let ultimoGroq=0;
function modelosGroqPermitidos(){
  const cfg=window.GabariteiIAConfig||{};
  if(Array.isArray(cfg.groqModels)&&cfg.groqModels.length)return cfg.groqModels;
  return cfg.groqModel?[cfg.groqModel]:[];
}
function modelosOpenRouterPermitidos(){
  const cfg=window.GabariteiIAConfig||{};
  if(Array.isArray(cfg.openrouterModels)&&cfg.openrouterModels.length)return cfg.openrouterModels;
  return cfg.openrouterModel?[cfg.openrouterModel]:[];
}
function limparRespostaJson(texto){
  const t=String(texto||'').trim();
  const semCerca=t.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim();
  if(!semCerca)return '';
  try{JSON.parse(semCerca);return semCerca;}catch(_){}
  const inicio=semCerca.indexOf('{'),fim=semCerca.lastIndexOf('}');
  if(inicio>=0&&fim>inicio){
    const recorte=semCerca.slice(inicio,fim+1);
    try{JSON.parse(recorte);return recorte;}catch(_){}
  }
  return semCerca;
}
function aguardar(ms,signal){
  return new Promise((resolve,reject)=>{
    let timer;
    const abortar=()=>{clearTimeout(timer);reject(Error('timeout: geração cancelada.'));};
    if(signal&&signal.aborted){abortar();return;}
    timer=setTimeout(()=>{if(signal)signal.removeEventListener('abort',abortar);resolve();},ms);
    if(signal)signal.addEventListener('abort',abortar,{once:true});
  });
}
async function solicitarGroq(prompt,parts,signal,onStatus,c,maxTokens,schema){
  const permitidos=modelosGroqPermitidos();
  if(!window.GabariteiIAConfig?.freeOnly||c.freeOnly!==true||!permitidos.includes(c.model)||!/^gsk_[A-Za-z0-9_-]{20,200}$/.test(c.apiKey||''))throw Error('Configure sua chave pessoal do Groq.');
  if(parts.some(p=>typeof p.text!=='string'))throw Error('Este modelo do Groq aceita texto. Para PDF/foto, use Gemini, OpenRouter com visão ou cole o texto do material.');
  const content=[prompt,...parts.map(p=>p.text),schema?'Responda somente JSON neste formato: '+JSON.stringify(schema):''].join('\n');
  const budget=Math.min(maxTokens,3500,7000-Math.ceil(content.length/2));
  if(budget<1800)throw Error('O material é grande para o limite gratuito do Groq. Use um trecho menor ou selecione Gemini/OpenRouter. Nenhum texto foi cortado.');
  if(signal?.aborted)throw Error('timeout: geração cancelada.');
  const wait=Math.max(0,61000-(Date.now()-ultimoGroq));
  if(wait){onStatus?.('Groq · aguardando a janela gratuita por até '+Math.ceil(wait/1000)+' s…');await aguardar(wait,signal);}
  if(signal?.aborted)throw Error('timeout: geração cancelada.');ultimoGroq=Date.now();onStatus?.('Analisando o texto · Groq / '+c.model+'…');
  const payload={model:c.model,messages:[{role:'user',content}],response_format:{type:'json_object'},max_completion_tokens:budget,temperature:0.35};
  if(c.model.startsWith('openai/gpt-oss-'))payload.reasoning_effort='low';
  const r=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',signal,headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.apiKey},body:JSON.stringify(payload)});
  const data=await r.json().catch(()=>null);
  if(!r.ok)throw Error('Groq HTTP '+r.status+': '+String(data?.error?.message||'Falha do provedor.').replaceAll(c.apiKey,'[chave protegida]'));
  const choice=data?.choices?.[0];if(choice?.finish_reason==='length')throw Error('A resposta do Groq ficou incompleta. Use um material menor.');
  if(typeof choice?.message?.content!=='string'||!choice.message.content.trim())throw Error('O Groq não retornou conteúdo.');return limparRespostaJson(choice.message.content);
}
async function solicitarOpenRouter(prompt,parts,signal,onStatus,c,maxTokens,schema){
  const cfg=window.GabariteiIAConfig||{},permitidos=modelosOpenRouterPermitidos();
  const vision=Array.isArray(cfg.openrouterVisionModels)?cfg.openrouterVisionModels:[];
  const pdfModels=Array.isArray(cfg.openrouterPdfModels)?cfg.openrouterPdfModels:[];
  if(!cfg.freeOnly||c.freeOnly!==true||!c.model||!c.model.endsWith(':free')||!permitidos.includes(c.model)||!/^sk-or-v1-[A-Za-z0-9_-]{20,200}$/.test(c.apiKey||''))throw Error('Configure sua chave pessoal do OpenRouter (modelos gratuitos :free).');
  const temMidia=parts.some(p=>p&&p.inlineData);
  const textoInstrucao=[prompt,schema?'Responda somente JSON válido (sem markdown ou texto fora do JSON) neste formato: '+JSON.stringify(schema):'Responda somente JSON válido, sem markdown.'].join('\n');
  let content;
  if(!temMidia){
    content=[textoInstrucao,...parts.map(p=>p.text||'')].join('\n');
  }else{
    const blocos=[{type:'text',text:textoInstrucao}];
    for(const p of parts){
      if(typeof p.text==='string'){blocos.push({type:'text',text:p.text});continue;}
      const mime=p?.inlineData?.mimeType||'',b64=p?.inlineData?.data||'';
      if(mime==='application/pdf'){
        if(!pdfModels.includes(c.model))throw Error('Este modelo do OpenRouter não lê PDF direto. Escolha Meta Muse Ember 1.1 (:free), use Gemini ou cole o texto.');
        blocos.push({type:'file',file:{filename:'material.pdf',file_data:'data:application/pdf;base64,'+b64}});
      }else if(['image/jpeg','image/png','image/webp'].includes(mime)){
        if(!vision.includes(c.model))throw Error('Este modelo do OpenRouter aceita apenas texto. Escolha Gemma 4 31B, Nemotron Super VL, Meta Muse Ember 1.1 ou use Gemini para fotos.');
        blocos.push({type:'image_url',image_url:{url:'data:'+mime+';base64,'+b64}});
      }else{
        throw Error('Formato de arquivo não suportado por este modelo do OpenRouter.');
      }
    }
    content=blocos;
  }
  if(signal?.aborted)throw Error('timeout: geração cancelada.');
  onStatus?.('Analisando o material · OpenRouter / '+c.model+'…');
  const referer=(typeof location!=='undefined'&&location.origin&&location.origin!=='null')?location.origin:'https://sg-devstudio.github.io/Gabaritei-OS/';
  let r;
  for(let tentativa=0;tentativa<2;tentativa++){
    if(signal?.aborted)throw Error('timeout: geração cancelada.');
    r=await fetch('https://openrouter.ai/api/v1/chat/completions',{
      method:'POST',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.apiKey,'HTTP-Referer':referer,'X-Title':'Gabaritei OS'},
      body:JSON.stringify({model:c.model,messages:[{role:'user',content}],max_tokens:Math.min(maxTokens,8000),temperature:0.35})
    });
    if((r.status!==503&&r.status!==502)||tentativa>0)break;
    if(r.body&&r.body.cancel)await r.body.cancel().catch(()=>{});
    onStatus?.('OpenRouter temporariamente ocupado. Tentando mais uma vez…');
    await aguardar(2000,signal);
  }
  const data=await r.json().catch(()=>null);
  if(!r.ok)throw Error('OpenRouter HTTP '+r.status+': '+String(data?.error?.message||'Falha do provedor.').replaceAll(c.apiKey,'[chave protegida]'));
  const choice=data?.choices?.[0];
  if(choice?.finish_reason==='length')throw Error('A resposta do OpenRouter ficou incompleta. Tente um trecho menor ou outro modelo.');
  const rawContent=typeof choice?.message?.content==='string'?choice.message.content:(Array.isArray(choice?.message?.content)?choice.message.content.map(b=>b?.text||'').join(''):'');
  const limpo=limparRespostaJson(rawContent);
  if(!limpo)throw Error('O OpenRouter não retornou conteúdo. Tente novamente ou troque de modelo.');
  return limpo;
}
/* Personal mode: credential is read from the authenticated owner's private profile.
   It is never bundled in this file, placed in a URL, or saved in a notebook. */
export async function solicitar(prompt,parts,signal,onStatus,credential,maxTokens=6000,responseSchema){
  if(credential?.provider==='groq')return solicitarGroq(prompt,parts,signal,onStatus,credential,maxTokens,responseSchema);
  if(credential?.provider==='openrouter')return solicitarOpenRouter(prompt,parts,signal,onStatus,credential,maxTokens,responseSchema);
  const settings=window.GabariteiIAConfig;
  if(!settings||!settings.freeOnly||!credential||credential.freeOnly!==true||!(settings.personalModels||[settings.model||'gemini-3.5-flash-lite']).includes(credential.model)||typeof credential.apiKey!=='string'||credential.apiKey.length<20)throw Error('A IA gratuita não está configurada para este perfil.');
  if(signal&&signal.aborted)throw Error('timeout: geração cancelada.');
  if(onStatus)onStatus('Analisando o material · '+credential.model+'…');
  let response;
  for(let tentativa=0;tentativa<2;tentativa++){
  if(signal&&signal.aborted)throw Error('timeout: geração cancelada.');
  response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(credential.model)+':generateContent',{
    method:'POST',signal,headers:{'Content-Type':'application/json','x-goog-api-key':credential.apiKey},
    body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt},...parts]}],generationConfig:{temperature:0.35,responseMimeType:'application/json',maxOutputTokens:maxTokens,thinkingConfig:{thinkingLevel:'LOW'},...(responseSchema?{responseSchema}:{})}})
  });
  if(response.status!==503||tentativa>0)break;
  if(response.body&&response.body.cancel)await response.body.cancel().catch(()=>{});
  if(onStatus)onStatus('O serviço está ocupado. Tentando esta etapa mais uma vez…');
  await aguardar(2000,signal);
  }
  const data=await response.json().catch(()=>null);
  if(!response.ok){const detail=String(data&&data.error&&data.error.message||'Falha do provedor.').replaceAll(credential.apiKey,'[chave protegida]');throw Error('HTTP '+response.status+': '+detail);}
  if(data&&data.candidates&&data.candidates[0]&&data.candidates[0].finishReason==='MAX_TOKENS')throw Error('A resposta ultrapassou o limite de geração. Tente novamente com um trecho menor.');
  const text=(data&&data.candidates&&data.candidates[0]&&data.candidates[0].content&&data.candidates[0].content.parts||[]).filter(part=>!part.thought).map(part=>part.text||'').join('');
  if(!text)throw Error('A IA não retornou conteúdo. Tente novamente.');
  return text;
}

export async function gerar(config,parts,signal,onStatus,credential,contexto){
  if(credential?.provider==='groq'&&contexto)contexto={...contexto,anteriores:contexto.anteriores.slice(-8).map(t=>t.slice(0,120))};
  return solicitar(window.QuestoesIA.prompt(config,contexto),parts,signal,onStatus,credential,config.quantidade>10?12000:6000);
}
function paraBase64Url(bytes){
  let bin='';
  for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export async function gerarPkceOpenRouter(){
  const raw=new Uint8Array(32);
  crypto.getRandomValues(raw);
  const codeVerifier=paraBase64Url(raw);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(codeVerifier));
  const codeChallenge=paraBase64Url(new Uint8Array(digest));
  return {codeVerifier,codeChallenge};
}
export function montarUrlOAuthOpenRouter(callbackUrl,codeChallenge){
  if(!callbackUrl||!codeChallenge)throw Error('Parâmetros inválidos para conectar o OpenRouter.');
  return 'https://openrouter.ai/auth?callback_url='+encodeURIComponent(callbackUrl)+'&code_challenge='+encodeURIComponent(codeChallenge)+'&code_challenge_method=S256';
}
export async function trocarCodigoOAuthOpenRouter(code,codeVerifier){
  const codigo=String(code||'').trim(),verificador=String(codeVerifier||'').trim();
  if(!codigo||!verificador)throw Error('Código de autorização do OpenRouter inválido ou expirado.');
  const r=await fetch('https://openrouter.ai/api/v1/auth/keys',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:codigo,code_verifier:verificador,code_challenge_method:'S256'})
  });
  const data=await r.json().catch(()=>null);
  if(!r.ok){
    const detalhe=String(data?.error?.message||'Não foi possível concluir a conexão com o OpenRouter.').replaceAll(verificador,'[oculto]');
    throw Error('OpenRouter OAuth HTTP '+r.status+': '+detalhe);
  }
  const key=String(data?.key||'').trim();
  if(!/^sk-or-v1-[A-Za-z0-9_-]{20,200}$/.test(key))throw Error('O OpenRouter não retornou uma chave válida. Tente conectar novamente.');
  return key;
}
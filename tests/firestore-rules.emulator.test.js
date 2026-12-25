'use strict';

const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} = require('@firebase/rules-unit-testing');
const {
  doc,
  collection,
  getDocs,
  getDoc,
  deleteDoc,
  setDoc,
  Timestamp
} = require('firebase/firestore');

const ativo = !!process.env.FIRESTORE_EMULATOR_HOST;
let ambiente;

test('configuração IA pessoal só pode ser lida pelo dono e não aceita escrita cliente', { skip: !ativo }, async () => {
  await ambiente.withSecurityRulesDisabled(async context=>setDoc(doc(context.firestore(),'users/aluno/privateSettings/ai'),{apiKey:'synthetic-test-only',freeOnly:true}));
  const owner=ambiente.authenticatedContext('aluno').firestore();
  const other=ambiente.authenticatedContext('outro').firestore();
  const anon=ambiente.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(owner,'users/aluno/privateSettings/ai')));
  await assertFails(getDoc(doc(other,'users/aluno/privateSettings/ai')));
  await assertFails(getDoc(doc(anon,'users/aluno/privateSettings/ai')));
  await assertFails(setDoc(doc(owner,'users/aluno/privateSettings/ai'),{apiKey:'changed'}));
  await assertFails(getDocs(collection(owner,'users/aluno/privateSettings')));
});

test('cadernos IA são privados e aceitam apenas documentos limitados', { skip: !ativo }, async () => {
  const owner=ambiente.authenticatedContext('aluno').firestore();
  const other=ambiente.authenticatedContext('outro').firestore();
  const anon=ambiente.unauthenticatedContext().firestore();
  const data={nome:'Meu caderno',quantidade:10,conteudo:'{}',criadoEm:'2026-11-10',atualizadoEm:'2026-11-10',arquivadoEm:''};
  await assertSucceeds(setDoc(doc(owner,'users/aluno/questionSets/exemplo'),data));
  await assertSucceeds(getDoc(doc(owner,'users/aluno/questionSets/exemplo')));
  await assertFails(getDoc(doc(other,'users/aluno/questionSets/exemplo')));
  await assertFails(getDoc(doc(anon,'users/aluno/questionSets/exemplo')));
  await assertFails(setDoc(doc(other,'users/aluno/questionSets/exemplo'),data));
  await assertFails(setDoc(doc(owner,'users/aluno/questionSets/invalido'),{...data,quantidade:101}));
  await assertFails(setDoc(doc(owner,'users/aluno/questionSets/grande'),{...data,conteudo:'x'.repeat(700001)}));
  await assertSucceeds(setDoc(doc(owner,'users/aluno/questionSets/exemplo'),{...data,arquivadoEm:'2026-11-10'}));
  await assertFails(deleteDoc(doc(other,'users/aluno/questionSets/exemplo')));
  await assertFails(deleteDoc(doc(anon,'users/aluno/questionSets/exemplo')));
  await assertSucceeds(deleteDoc(doc(owner,'users/aluno/questionSets/exemplo')));
});

test.before(async () => {
  if (!ativo) return;
  ambiente = await initializeTestEnvironment({
    projectId: 'demo-gabaritei-os',
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8')
    }
  });
});

test.beforeEach(async () => {
  if (ambiente) await ambiente.clearFirestore();
});

test.after(async () => {
  if (ambiente) await ambiente.cleanup();
});

function banco(uid, email) {
  return ambiente.authenticatedContext(uid, { email: email || uid + '@teste.local' }).firestore();
}

function metadataAtual() {
  return {
    formato: 2,
    chunks: 1,
    updatedAt: new Date().toISOString(),
    clientId: 'teste',
    rev: 1,
    resumo: { registros: 0, planos: 0 },
    savedAt: Timestamp.now()
  };
}

test('dono grava formato particionado e ainda pode migrar formato legado', { skip: !ativo }, async () => {
  const db = banco('aluno');
  await assertSucceeds(setDoc(doc(db, 'users/aluno/state/current'), metadataAtual()));
  await assertSucceeds(setDoc(doc(db, 'users/aluno/state/current-chunk-00'), {
    payload: '{"versao":2}',
    index: 0,
    rev: 1,
    savedAt: Timestamp.now()
  }));
  await assertSucceeds(setDoc(doc(db, 'users/aluno/state/backup-0'), {
    state: { versao: 2, planos: [] },
    criadoEm: new Date().toISOString(),
    clientId: 'legado',
    savedAt: Timestamp.now()
  }));
});

test('marcador principal impede que cliente antigo grave current sem geração', { skip: !ativo }, async () => {
  const db = banco('aluno');
  const principal = Object.assign(metadataAtual(), {
    syncGeneration: 'principal-geracao-teste'
  });
  await assertSucceeds(setDoc(doc(db, 'users/aluno/state/current'), principal));
  await assertFails(setDoc(doc(db, 'users/aluno/state/current'), metadataAtual()));
  await assertSucceeds(setDoc(doc(db, 'users/aluno/state/current'), Object.assign(metadataAtual(), {
    syncGeneration: 'principal-geracao-teste'
  })));
});

test('IDs extras e partes fora do limite são negados', { skip: !ativo }, async () => {
  const db = banco('aluno');
  await assertFails(setDoc(doc(db, 'users/aluno/state/lixeira'), metadataAtual()));
  await assertFails(setDoc(doc(db, 'users/aluno/state/current-chunk-24'), {
    payload: '{}',
    index: 24,
    rev: 1,
    savedAt: Timestamp.now()
  }));
});

test('partes aceitam Unicode dentro do codec e negam texto acima do limite', { skip: !ativo }, async () => {
  const db = banco('aluno');
  await assertSucceeds(setDoc(doc(db, 'users/aluno/state/current-chunk-00'), {
    payload: '🧠'.repeat(90000),
    index: 0,
    rev: 1,
    savedAt: Timestamp.now()
  }));
  await assertFails(setDoc(doc(db, 'users/aluno/state/current-chunk-01'), {
    payload: 'x'.repeat(180001),
    index: 1,
    rev: 1,
    savedAt: Timestamp.now()
  }));
});

test('um usuário não lê nem grava o estado de outro', { skip: !ativo }, async () => {
  const db = banco('intruso');
  await assertFails(getDoc(doc(db, 'users/aluno/state/current')));
  await assertFails(setDoc(doc(db, 'users/aluno/state/current'), metadataAtual()));
});

test('push aceita somente tokens e limita vinte dispositivos', { skip: !ativo }, async () => {
  const db = banco('aluno');
  const vinte = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [
    'token-' + i,
    { criadoEm: new Date().toISOString(), ua: 'teste' }
  ]));
  await assertSucceeds(setDoc(doc(db, 'users/aluno/push/tokens'), vinte));
  await assertFails(setDoc(doc(db, 'users/aluno/push/outro'), { token: {} }));
  await assertFails(setDoc(doc(db, 'users/aluno/push/tokens'), {
    ...vinte,
    'token-20': { criadoEm: new Date().toISOString(), ua: 'teste' }
  }));
});

test('catálogo continua público e pedido é limitado ao próprio usuário', { skip: !ativo }, async () => {
  const anonimo = ambiente.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(anonimo, 'public/catalogo')));

  const db = banco('aluno');
  await assertSucceeds(setDoc(doc(db, 'pedidosEdital/aluno'), {
    texto: 'TJSP Escrevente 2027',
    status: 'novo',
    criadoEm: new Date().toISOString(),
    usuario: { uid: 'aluno', email: 'aluno@teste.local', nome: 'Aluno' },
    savedAt: Timestamp.now()
  }));
  await assertFails(setDoc(doc(db, 'pedidosEdital/outro'), {
    texto: 'TJSP Escrevente 2027',
    status: 'novo',
    criadoEm: new Date().toISOString(),
    usuario: { uid: 'aluno', email: 'aluno@teste.local', nome: 'Aluno' },
    savedAt: Timestamp.now()
  }));
});

test('redações são privadas e a exclusão usa lixeira sem apagar o documento', {skip:!ativo},async()=>{
 const owner=ambiente.authenticatedContext('aluno').firestore(),other=ambiente.authenticatedContext('outro').firestore(),anon=ambiente.unauthenticatedContext().firestore();
 const data={tema:'Tema de treino',conteudo:'{}',criadoEm:'2026-11-11',atualizadoEm:'2026-11-11',excluidoEm:''};
 await assertSucceeds(setDoc(doc(owner,'users/aluno/essays/exemplo'),data));
 await assertSucceeds(getDoc(doc(owner,'users/aluno/essays/exemplo')));
 await assertFails(getDoc(doc(other,'users/aluno/essays/exemplo')));await assertFails(getDoc(doc(anon,'users/aluno/essays/exemplo')));
 await assertFails(setDoc(doc(other,'users/aluno/essays/exemplo'),data));
 await assertFails(setDoc(doc(owner,'users/aluno/essays/grande'),{...data,conteudo:'x'.repeat(120001)}));
 await assertFails(setDoc(doc(owner,'users/aluno/essays/extra'),{...data,publico:true}));
 await assertSucceeds(setDoc(doc(owner,'users/aluno/essays/exemplo'),{...data,excluidoEm:'2026-11-11'}));
 await assertSucceeds(setDoc(doc(owner,'users/aluno/essays/exemplo'),data));await assertFails(deleteDoc(doc(owner,'users/aluno/essays/exemplo')));
});

test('chave pessoal é privada e não permite configurar provedores pagos', {skip:!ativo}, async()=>{
 const owner=ambiente.authenticatedContext('aluno').firestore(),other=ambiente.authenticatedContext('outro').firestore();
 const target='users/aluno/privateSettings/aiPersonal',data={apiKey:'AIza'+'A'.repeat(35),model:'gemini-3.8-flash',freeOnly:true};
 await assertSucceeds(setDoc(doc(owner,target),data));await assertSucceeds(getDoc(doc(owner,target)));
 await assertFails(getDoc(doc(other,target)));await assertFails(setDoc(doc(other,target),data));await assertFails(deleteDoc(doc(other,target)));
 await assertFails(setDoc(doc(owner,target),{...data,freeOnly:false}));await assertFails(setDoc(doc(owner,target),{...data,model:'other-model'}));
 await assertFails(setDoc(doc(owner,target),{...data,apiKey:'invalid'}));await assertSucceeds(deleteDoc(doc(owner,target)));
});

test('chave Groq é isolada por conta e limitada ao modelo permitido',{skip:!ativo},async()=>{
 const owner=ambiente.authenticatedContext('aluno').firestore(),other=ambiente.authenticatedContext('outro').firestore(),anon=ambiente.unauthenticatedContext().firestore(),target='users/aluno/privateSettings/groq';
 const data={apiKey:'gsk_'+'x'.repeat(40),model:'openai/gpt-oss-120b',freeOnly:true};
 await assertSucceeds(setDoc(doc(owner,target),data));await assertSucceeds(getDoc(doc(owner,target)));await assertFails(getDoc(doc(other,target)));await assertFails(getDoc(doc(anon,target)));await assertFails(setDoc(doc(other,target),data));await assertFails(deleteDoc(doc(other,target)));
 await assertFails(setDoc(doc(owner,target),{...data,model:'other'}));await assertFails(setDoc(doc(owner,target),{...data,freeOnly:false}));await assertFails(setDoc(doc(owner,target),{...data,apiKey:'invalid'}));await assertSucceeds(deleteDoc(doc(owner,target)));
});

test('fila OpenBot de redações isola Samuel e Fáfa, bloqueia terceiros e impede duplicação ou forjamento', { skip: !ativo }, async () => {
  const samuelUid = 'RAsqVsn3LKfinbm2OJzJzYdvny23';
  const fafaUid = 'RbbSCeB4xoYyGVOwZocyr3N9S2R2';
  const samuel = ambiente.authenticatedContext(samuelUid, { email: 'casar70@gmail.com', email_verified: true }).firestore();
  const fafa = ambiente.authenticatedContext(fafaUid, { email: 'fafa.medeiros1702@gmail.com', email_verified: true }).firestore();
  const samuelNaoVerificado = ambiente.authenticatedContext(samuelUid, { email: 'casar70@gmail.com', email_verified: false }).firestore();
  const uidErrado = ambiente.authenticatedContext('terceiro-uid', { email: 'casar70@gmail.com', email_verified: true }).firestore();
  const emailErrado = ambiente.authenticatedContext(samuelUid, { email: 'outro@gmail.com', email_verified: true }).firestore();
  const terceiro = ambiente.authenticatedContext('terceiro-verificado', { email: 'terceiro@gmail.com', email_verified: true }).firestore();
  const anon = ambiente.unauthenticatedContext().firestore();

  const makeJob = (essayId, overrides = {}) => ({
    essayId,
    requestId: 'req-1234567890',
    contentHash: 'a'.repeat(64),
    tema: 'Tema de teste OpenBot',
    status: 'queued',
    provider: 'openbot',
    agent: 'papiro',
    attempt: 1,
    requestedAt: '2026-12-25T12:00:00.000Z',
    updatedAt: '2026-12-25T12:00:00.000Z',
    errorMessage: '',
    ...overrides
  });

  // Samuel e Fáfa criam e leem somente na própria conta.
  await assertSucceeds(setDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-1`), makeJob('red-1')));
  await assertSucceeds(getDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-1`)));
  await assertSucceeds(setDoc(doc(fafa, `users/${fafaUid}/essayCorrectionJobs/red-f1`), makeJob('red-f1')));
  await assertSucceeds(getDoc(doc(fafa, `users/${fafaUid}/essayCorrectionJobs/red-f1`)));

  // Isolamento estrito entre Samuel e Fáfa.
  await assertFails(getDoc(doc(samuel, `users/${fafaUid}/essayCorrectionJobs/red-f1`)));
  await assertFails(setDoc(doc(samuel, `users/${fafaUid}/essayCorrectionJobs/red-f2`), makeJob('red-f2')));
  await assertFails(getDoc(doc(fafa, `users/${samuelUid}/essayCorrectionJobs/red-1`)));
  await assertFails(setDoc(doc(fafa, `users/${samuelUid}/essayCorrectionJobs/red-2`), makeJob('red-2')));

  // Bloqueio total para terceiros, não verificados, UID/e-mail divergentes e anônimo.
  await assertFails(setDoc(doc(samuelNaoVerificado, `users/${samuelUid}/essayCorrectionJobs/red-nv`), makeJob('red-nv')));
  await assertFails(setDoc(doc(uidErrado, 'users/terceiro-uid/essayCorrectionJobs/red-t1'), makeJob('red-t1')));
  await assertFails(setDoc(doc(emailErrado, `users/${samuelUid}/essayCorrectionJobs/red-ee`), makeJob('red-ee')));
  await assertFails(setDoc(doc(terceiro, 'users/terceiro-verificado/essayCorrectionJobs/red-t2'), makeJob('red-t2')));
  await assertFails(getDoc(doc(terceiro, `users/${samuelUid}/essayCorrectionJobs/red-1`)));
  await assertFails(getDoc(doc(anon, `users/${samuelUid}/essayCorrectionJobs/red-1`)));

  // Cliente não pode forjar status, deletar nem sobrescrever job ainda em fila.
  await assertFails(setDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-forjado`), makeJob('red-forjado', { status: 'completed' })));
  await assertFails(setDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-1`), makeJob('red-1', { requestId: 'req-outro-9999', attempt: 2 })));
  await assertFails(deleteDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-1`)));

  // Após falha registrada pelo servidor, titular pode reenviar o mesmo essayId incrementando attempt e mudando requestId.
  await ambiente.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `users/${samuelUid}/essayCorrectionJobs/red-1`), {
      ...makeJob('red-1'),
      status: 'failed',
      failedAt: '2026-12-25T12:05:00.000Z',
      errorMessage: 'Falha simulada'
    });
  });
  await assertFails(setDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-1`), makeJob('red-1', { attempt: 2 }))); // mesmo requestId negado
  await assertFails(setDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-1`), makeJob('red-1', { requestId: 'req-retry-2222', attempt: 1 }))); // attempt não incrementado negado
  await assertSucceeds(setDoc(doc(samuel, `users/${samuelUid}/essayCorrectionJobs/red-1`), makeJob('red-1', { requestId: 'req-retry-2222', attempt: 2 })));
});

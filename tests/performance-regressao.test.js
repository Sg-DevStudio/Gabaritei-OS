'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const raiz = path.join(__dirname, '..');
const { loadDomain } = require('./helpers/load-domain');
const { loadStore } = require('./helpers/load-store');

function loadTrilha() {
  const ctx = {
    console, Date, Math, JSON, Object, Array, Set, Map, WeakMap, RegExp, Error, Number, String, Boolean,
    URL, URLSearchParams, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isFinite,
    addEventListener: () => {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(raiz, 'js/trilha.js'), 'utf8'), ctx, { filename: 'js/trilha.js' });
  return ctx.Trilha;
}

test('Trilha.infoVideo respeita sinalizador genérico embeddable:false sem exceção por ID', () => {
  const Trilha = loadTrilha();
  const url = 'https://www.youtube.com/watch?v=cm7STUAgNJQ';
  const padrao = Trilha.infoVideo(url, 'Questão comentada (12 min)');
  assert.equal(padrao.provider, 'youtube');
  assert.match(padrao.embedUrl, /youtube-nocookie\.com\/embed\/cm7STUAgNJQ/);
  assert.equal(padrao.duracaoTexto, '12:00');

  const externo = Trilha.infoVideo(url, 'Questão comentada (12 min)', { embeddable: false });
  assert.equal(externo.provider, 'youtube');
  assert.equal(externo.embedUrl, '');
  assert.equal(externo.duracaoTexto, '12:00');
  assert.equal(externo.thumb, padrao.thumb);

  const externoFlag = Trilha.infoVideo(url, 'Questão comentada (12 min)', { somenteExterno: true });
  assert.equal(externoFlag.embedUrl, '');
});

test('Trilha.salvarLink preserva embeddable:false quando URL não muda e limpa se URL muda', () => {
  const Trilha = loadTrilha();
  const state = {
    planoAtivoId: 'p1',
    plano: { concurso: 'Plano Teste' },
    disciplinas: [{ id: 'EST', nome: 'Estatuto', topicos: [{ id: 'EST-02', nome: 'Res. CJF 668/2020' }] }],
    links: [{
      id: 'v1', tipo: 'trilha', formato: 'video_comentado', embeddable: false,
      topicoChave: 'plano:EST:EST-02', nome: 'Vídeo original',
      url: 'https://www.youtube.com/watch?v=cm7STUAgNJQ'
    }],
    planos: [{ id: 'p1', links: [] }]
  };
  const op = Trilha.opcoesTopico(state, 'EST', 'Estatuto', 'EST-02', 'Res. CJF 668/2020');
  const sub = op.subtopicos[0];
  const atual = sub.links[0];

  const editadoMesmaUrl = Trilha.salvarLink(state, sub, {
    atual,
    nome: 'Vídeo renomeado',
    url: 'https://www.youtube.com/watch?v=cm7STUAgNJQ',
    formato: 'video_comentado',
    principal: false
  });
  assert.equal(editadoMesmaUrl.embeddable, false);

  const editadoOutraUrl = Trilha.salvarLink(state, sub, {
    atual: editadoMesmaUrl,
    nome: 'Outro vídeo',
    url: 'https://www.youtube.com/watch?v=oqlx-bHd8Ps',
    formato: 'video_comentado',
    principal: false
  });
  assert.equal(editadoOutraUrl.embeddable, undefined);
});

test('Trilha.opcoesTopico mantém paridade exata entre índice gsPre e chamada direta', () => {
  const Trilha = loadTrilha();
  const state = {
    planoAtivoId: 'p1',
    plano: { concurso: 'Plano Combinado' },
    disciplinas: [
      { id: 'POR', nome: 'Língua Portuguesa', topicos: [{ id: 'POR-10', nome: 'Regência verbal e nominal' }] },
      { id: 'ADM', nome: 'Direito Administrativo', topicos: [{ id: 'ADM-01', nome: 'Atos administrativos' }] }
    ],
    links: [
      { id: 'l1', tipo: 'trilha', topicoChave: 'plano:POR:POR-10', nome: 'Gran', url: 'https://questoes.grancursosonline.com.br/questoes?assunto=123' },
      { id: 'l2', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'plano:POR:POR-10', nome: 'Regência (24 min)', url: 'https://www.youtube.com/watch?v=qhUQPgxsmgQ' },
      { id: 'l3', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'ADM:ADM-01', nome: 'Atos (18 min)', url: 'https://youtu.be/abcDEF12345' }
    ]
  };
  const gs = Trilha.grupos(state);
  const a1 = Trilha.opcoesTopico(state, 'POR', 'Língua Portuguesa', 'POR-10', 'Regência verbal e nominal', gs);
  const b1 = Trilha.opcoesTopico(state, 'POR', 'Língua Portuguesa', 'POR-10', 'Regência verbal e nominal');
  assert.deepEqual(a1.subtopicos[0].links, b1.subtopicos[0].links);

  // Mutação in-place em state.links após montar gs deve ser refletida sem stale cache
  state.links.push({ id: 'l4', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'plano:POR:POR-10', nome: 'Extra (10 min)', url: 'https://youtu.be/xyzXYZ12345' });
  const a2 = Trilha.opcoesTopico(state, 'POR', 'Língua Portuguesa', 'POR-10', 'Regência verbal e nominal', gs);
  assert.equal(a2.subtopicos[0].links.length, 3);
  const gs2 = Trilha.grupos(state);
  state.links[0] = { ...state.links[0], topicoChave: 'POR:POR-10', nome: 'Editado' };
  const resultado = Trilha.opcoesTopico(state, 'POR', 'Língua Portuguesa', 'POR-10', 'Regência verbal e nominal', gs2);
  assert.deepEqual(Array.from(resultado.subtopicos[0].links, l => l.nome), ['Editado', 'Regência (24 min)', 'Extra (10 min)']);
});

test('Domain.diagnosticoAprendizagem e desempenhoGeral otimizados preservam regras de recência, 2 dias e revisão atrasada', () => {
  const D = loadDomain();
  const hoje = '2026-12-23';
  const state = {
    planoAtivoId: 'p1',
    plano: { meta: { corte_pct: 80 } },
    disciplinas: [
      {
        id: 'D1', nome: 'Disc 1', peso: 2,
        topicos: [
          { id: 'T1', nome: 'Manter', incidencia_pct: 50 },
          { id: 'T2', nome: 'Revisar atrasada', incidencia_pct: 50 },
          { id: 'T3', nome: 'Recuperar nota baixa', incidencia_pct: 50 },
          { id: 'T4', nome: 'Diagnóstico 1 dia', incidencia_pct: 50 }
        ]
      }
    ],
    sessoes: [
      { id: 's1', planoId: 'p1', topicoId: 'T1', data: '2026-12-20', qFeitas: 10, qCertas: 9 },
      { id: 's2', planoId: 'p1', topicoId: 'T1', data: '2026-12-22', qFeitas: 10, qCertas: 9 },
      { id: 's3', planoId: 'p1', topicoId: 'T2', data: '2026-12-20', qFeitas: 10, qCertas: 9 },
      { id: 's4', planoId: 'p1', topicoId: 'T2', data: '2026-12-22', qFeitas: 10, qCertas: 9 },
      { id: 's5', planoId: 'p1', topicoId: 'T3', data: '2026-12-20', qFeitas: 10, qCertas: 5 },
      { id: 's6', planoId: 'p1', topicoId: 'T3', data: '2026-12-22', qFeitas: 10, qCertas: 5 },
      { id: 's7', planoId: 'p1', topicoId: 'T4', data: '2026-12-22', qFeitas: 25, qCertas: 24 }
    ],
    revisoes: [
      { id: 'r1', planoId: 'p1', topicoId: 'T2', tipo: '7d', dataAgendada: '2026-12-20', dataConcluida: null }
    ]
  };
  const diag = D.diagnosticoAprendizagem(state, hoje);
  const byId = Object.fromEntries(diag.itens.map(i => [i.topicoId, i.situacao]));
  assert.equal(byId.T1, 'manter');
  assert.equal(byId.T2, 'revisar');
  assert.equal(byId.T3, 'recuperar');
  assert.equal(byId.T4, 'diagnostico');
  assert.equal(diag.evidenciados, 1);
  assert.equal(diag.avaliados, 4);
  assert.equal(D.desempenhoGeral(state), 82);
});

test('Store.salvar detecta mutação aninhada em materiais e mantém estruturaHash estável sem mutação', async () => {
  const Store = loadStore();
  const state = Store.estadoVazio();
  state.planos.push({
    id: 'p1',
    criadoEm: '2026-12-01T10:00:00.000Z',
    plano: { concurso: 'Teste Store', modoPlanejamento: 'cronograma' },
    disciplinas: [{ id: 'D1', nome: 'Direito', topicos: [{ id: 'T1', nome: 'Atos', status: 'pendente' }] }],
    cronogramas: { sustentavel: [], hardcore: [] },
    links: []
  });
  state.planoAtivoId = 'p1';
  state.materiais.push({
    id: 'm1',
    nome: 'Aula 01.pdf',
    vinculos: [{ planoId: 'p1', disciplinaId: 'D1', topicoId: 'T1' }],
    atualizadoEm: '2026-12-01T10:00:00.000Z'
  });
  assert.equal(Store.salvar(state).ok, true);
  const hash1 = state.planos[0].estruturaHash;
  const rev1 = state.planos[0].estruturaRev;
  const matTs1 = state.materiais[0].atualizadoEm;

  // Novo salvar sem mudanças não deve avançar estruturaRev nem re-carimbar material inalterado
  assert.equal(Store.salvar(state).ok, true);
  assert.equal(state.planos[0].estruturaHash, hash1);
  assert.equal(state.planos[0].estruturaRev, rev1);
  assert.equal(state.materiais[0].atualizadoEm, matTs1);

  // Mutação aninhada dentro de vinculos deve atualizar atualizadoEm do material
  state.materiais[0].vinculos.push({ planoId: 'p1', disciplinaId: 'D1', topicoId: 'T2' });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(Store.salvar(state).ok, true);
  assert.notEqual(state.materiais[0].atualizadoEm, matTs1);
});

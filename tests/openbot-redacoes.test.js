'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const Redacoes = require('../js/redacoes');
const workerPath = 'C:\\Users\\Samuel Gomes\\OpenBot\\Shared\\Gabaritei-OpenBot-Redacoes\\gabaritei-redacoes-worker.cjs';
const hasWorker = fs.existsSync(workerPath);
const worker = hasWorker ? require(workerPath) : null;

const redacaoExemplo = {
  tema: 'Transformação digital e inclusão nos serviços públicos',
  banca: 'CESPE / Cebraspe',
  proposta: 'Discuta os desafios da digitalização de serviços públicos para populações vulneráveis e proponha medidas concretas.',
  criterios: 'Adequação ao tema, argumentação, coesão e norma-padrão.',
  texto:
    'A digitalização dos serviços públicos acelerou atendimentos e reduziu filas em diversas repartições brasileiras. Contudo, oferecer apenas canais eletrônicos exclui cidadãos sem acesso estável à internet ou familiaridade digital.\n\n' +
    'Para enfrentar esse obstáculo, o poder público deve combinar plataformas acessíveis com pontos presenciais assistidos em bairros periféricos. Assim, a inovação tecnológica cumpre o princípio constitucional da eficiência sem violar a igualdade de acesso.'
};

const parecerValido = () => ({
  resumo:
    'Pontos fortes: Posicionamento claro sobre a digitalização e articulação objetiva entre eficiência e igualdade de acesso.\nPontos fracos: Falta exemplificar um serviço público concreto afetado pela exclusão digital e detalhar o agente responsável pela implementação.',
  criterios: [
    {
      nome: 'Adequação ao tema',
      analise: 'Aborda diretamente digitalização e inclusão de populações vulneráveis.',
      trecho: 'oferecer apenas canais eletrônicos exclui cidadãos sem acesso estável à internet',
      sugestao: 'Cite um serviço público concreto, como benefícios previdenciários ou agendamento de saúde.'
    },
    {
      nome: 'Argumentação',
      analise: 'Apresenta causa e proposta, mas pode aprofundar como financiar os pontos presenciais.',
      trecho: 'o poder público deve combinar plataformas acessíveis com pontos presenciais assistidos',
      sugestao: 'Indique o órgão executor e o meio de implantação, como parcerias entre União e municípios.'
    },
    {
      nome: 'Coesão e coerência',
      analise: 'Boa progressão com conectivos adequados entre os parágrafos.',
      trecho: 'Para enfrentar esse obstáculo,',
      sugestao: 'Retome explicitamente a desigualdade de acesso no fechamento do segundo parágrafo.'
    },
    {
      nome: 'Norma-padrão',
      analise: 'Registro formal adequado e sem desvios graves de concordância.',
      trecho: 'sem violar a igualdade de acesso.',
      sugestao: 'Mantenha a concisão evitando períodos longos sem pausa.'
    }
  ],
  ajustes: [
    {
      trecho: 'oferecer apenas canais eletrônicos exclui cidadãos sem acesso estável à internet',
      explicacao: 'Um exemplo concreto fortalece o repertório exigido pela proposta.',
      sugestao: 'oferecer apenas canais eletrônicos exclui cidadãos sem acesso estável à internet, como idosos que dependem de agendamentos presenciais no SUS'
    },
    {
      trecho: 'o poder público deve combinar plataformas acessíveis com pontos presenciais assistidos',
      explicacao: 'A proposta ganha força quando nomeia o agente e o meio de execução.',
      sugestao: 'prefeituras e órgãos federais devem integrar plataformas acessíveis a postos presenciais assistidos em escolas e CRAS'
    }
  ],
  proximoTreino: 'Reescreva o segundo parágrafo detalhando agente, ação, meio e finalidade da medida.',
  nota: 100
});

test('firebase-sync identifica exclusivamente Samuel e Fáfa por UID + e-mail verificado', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'firebase-sync.js'), 'utf8');
  assert.match(src, /RAsqVsn3LKfinbm2OJzJzYdvny23:\s*'casar70@gmail\.com'/);
  assert.match(src, /RbbSCeB4xoYyGVOwZocyr3N9S2R2:\s*'fafa\.medeiros1702@gmail\.com'/);
  const fnMatch = src.match(/function podeUsarOpenBotRedacoes\(user\)\s*\{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'função podeUsarOpenBotRedacoes deve existir');
  assert.match(fnMatch[0], /user\.emailVerified !== true/);
  assert.doesNotMatch(fnMatch[0], /displayName/);
  assert.match(src, /enviarRedacaoOpenBot/);
  assert.match(src, /observarFilaRedacoesOpenBot/);
});

test('worker OpenBot valida contas autorizadas, bloqueia terceiros e calcula o mesmo hash do cliente', { skip: !hasWorker }, () => {
  assert.equal(worker.assertAuthorizedUid('RAsqVsn3LKfinbm2OJzJzYdvny23').email, 'casar70@gmail.com');
  assert.equal(worker.assertAuthorizedUid('RbbSCeB4xoYyGVOwZocyr3N9S2R2').email, 'fafa.medeiros1702@gmail.com');
  assert.throws(() => worker.assertAuthorizedUid('R7IGGEjT2wQPMoVbJJhfoNSY2Bv2'), /não autorizada/);
  assert.throws(() => worker.assertAuthorizedUid('terceiro-uid'), /não autorizada/);
  assert.throws(() => worker.assertAuthorizedUid(''), /não autorizada/);

  const clientHash = crypto.createHash('sha256').update(Redacoes.canonico(redacaoExemplo), 'utf8').digest('hex');
  const workerHash = worker.computeContentHash(redacaoExemplo);
  assert.equal(workerHash, clientHash);
});

test('worker OpenBot exige Pontos fortes/fracos, citações literais e descarta nota numérica', { skip: !hasWorker }, () => {
  const ok = worker.validarAvaliacao(parecerValido(), redacaoExemplo);
  assert.equal(ok.nota, null);
  assert.equal(ok.criterios.length, 4);
  assert.equal(ok.ajustes.length, 2);

  const semBlocos = { ...parecerValido(), resumo: 'Resumo genérico sem os blocos obrigatórios.' };
  assert.throws(() => worker.validarAvaliacao(semBlocos, redacaoExemplo), /Pontos fortes/);

  const citacaoFalsa = parecerValido();
  citacaoFalsa.ajustes[0].trecho = 'Trecho inventado que não existe na redação';
  assert.throws(() => worker.validarAvaliacao(citacaoFalsa, redacaoExemplo), /não está no texto original/);
});

test('worker OpenBot detecta jobs pendentes e reclaim somente após timeout de processamento', { skip: !hasWorker }, () => {
  const now = Date.parse('2026-12-25T12:30:00.000Z');
  assert.equal(worker.isJobPending({ data: { provider: 'openbot', agent: 'papiro', status: 'queued' } }, now), true);
  assert.equal(worker.isJobPending({ data: { provider: 'openbot', agent: 'papiro', status: 'completed' } }, now), false);
  assert.equal(worker.isJobPending({ data: { provider: 'openbot', agent: 'papiro', status: 'failed' } }, now), false);
  assert.equal(worker.isJobPending({ data: { provider: 'openbot', agent: 'papiro', status: 'processing', claimedAt: '2026-12-25T12:25:00.000Z' } }, now), false);
  assert.equal(worker.isJobPending({ data: { provider: 'openbot', agent: 'papiro', status: 'processing', claimedAt: '2026-12-25T12:10:00.000Z' } }, now), true);
});

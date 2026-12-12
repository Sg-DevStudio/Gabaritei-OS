'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadDomain } = require('./helpers/load-domain');
const { loadStore } = require('./helpers/load-store');

const D = loadDomain();
const S = loadStore();

global.window = global.window || {};
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'contagem-prova.js'), 'utf8'));
const C = window.ContagemProva;

function criarEstadoComProva(alvo, opts) {
  opts = opts || {};
  const st = S.estadoVazio();
  st.plano = {
    concurso: opts.concurso || 'TJSP Escrevente (Edital 2026)',
    radar: alvo ? { janela_prova: [alvo, alvo] } : null,
    ritmos: opts.horasSemana ? { sustentavel: { h_semana: opts.horasSemana } } : null,
    ritmoAtivo: 'sustentavel'
  };
  if (opts.rascunho) st.plano.rascunho = true;
  if (opts.boasVindasExibida) st.plano.contagemBoasVindasExibida = true;
  st.disciplinas = [
    {
      id: 'DIR',
      nome: 'Direito',
      topicos: Array.from({ length: 20 }, (_, i) => ({
        id: 'DIR-' + (i + 1),
        nome: 'Tópico ' + (i + 1),
        status: i < 6 ? 'teoria_concluida' : 'nao_iniciado'
      }))
    }
  ];
  return st;
}

test('calcula dias, horas, fins de semana reais, blocos e ritmo de tópicos para data exata', () => {
  const st = criarEstadoComProva('2027-03-15', { horasSemana: 21 });
  const r = C.calcular(st, D, '2026-12-12');
  assert.ok(r);
  assert.equal(r.concurso, 'TJSP Escrevente');
  assert.equal(r.mensal, false);
  assert.equal(r.diasRestantes, 93);
  assert.equal(r.horasCorridas, 93 * 24);
  assert.equal(r.semanasCompletas, 13);
  assert.equal(r.horasEstudo, Math.round((93 / 7) * 21));
  assert.equal(r.totalBlocosReais, 94);
  assert.equal(r.blocos.length, 94);
  assert.equal(r.blocos[0].ehHoje, true);
  assert.equal(r.blocos[0].iso, '2026-12-12');
  assert.equal(r.blocos[r.blocos.length - 1].ehProva, true);
  assert.equal(r.blocos[r.blocos.length - 1].iso, '2027-03-15');
  assert.equal(r.blocos[r.blocos.length - 1].rotulo, '★');
  assert.equal(r.sabados, 14);
  assert.equal(r.domingos, 14);
  assert.equal(r.topicosRestantes, 14);
  assert.equal(r.topicosPorSemana, 1);
});

test('calcula previsão mensal (YYYY-MM) e usa fallback da rotina semanal quando não há ritmo', () => {
  const st = criarEstadoComProva('2027-02');
  st.config.rotinaEstudos = {
    dias: {
      seg: { ativo: true, minutos: 120 },
      ter: { ativo: true, minutos: 120 },
      qua: { ativo: true, minutos: 120 },
      qui: { ativo: true, minutos: 120 },
      sex: { ativo: true, minutos: 120 },
      sab: { ativo: true, minutos: 240 },
      dom: { ativo: false, minutos: 0 }
    }
  };
  const r = C.calcular(st, D, '2026-12-12');
  assert.ok(r);
  assert.equal(r.mensal, true);
  assert.equal(r.dataAlvoISO, '2027-02-01');
  assert.equal(r.diasRestantes, 51);
  assert.equal(r.horasSemana, 14);
  assert.equal(r.horasEstudo, Math.round((51 / 7) * 14));
  assert.match(r.dataLabel, /previsão/i);
});

test('trata dia da prova hoje e data ultrapassada com segurança', () => {
  const stHoje = criarEstadoComProva('2026-12-12');
  const rHoje = C.calcular(stHoje, D, '2026-12-12');
  assert.equal(rHoje.ehHoje, true);
  assert.equal(rHoje.passou, false);
  assert.equal(rHoje.diasRestantes, 0);
  assert.equal(rHoje.blocos.length, 1);
  assert.equal(rHoje.blocos[0].ehProva, true);

  const stPassou = criarEstadoComProva('2026-12-01');
  const rPassou = C.calcular(stPassou, D, '2026-12-12');
  assert.equal(rPassou.passou, true);
  assert.equal(rPassou.diasPassados, 11);
  assert.equal(rPassou.blocos.length, 0);
});

test('limita quantidade de bloquinhos no DOM para provas muito distantes preservando o marco final', () => {
  const st = criarEstadoComProva('2028-12-12');
  const r = C.calcular(st, D, '2026-12-12');
  assert.equal(r.diasRestantes, 731);
  assert.equal(r.blocos.length, C.MAX_BLOCOS_DOM);
  assert.ok(r.blocosOcultos > 300);
  assert.equal(r.blocos[0].ehHoje, true);
  assert.equal(r.blocos[r.blocos.length - 1].ehProva, true);
  assert.equal(r.blocos[r.blocos.length - 1].iso, '2028-12-12');
});

test('regra de boas-vindas dispara apenas uma vez para plano confirmado com prova futura', () => {
  assert.equal(C.deveAbrirBoasVindas(criarEstadoComProva('2027-03-15'), D, '2026-12-12'), true);
  assert.equal(C.deveAbrirBoasVindas(criarEstadoComProva('2027-03-15', { rascunho: true }), D, '2026-12-12'), false);
  assert.equal(C.deveAbrirBoasVindas(criarEstadoComProva('2027-03-15', { boasVindasExibida: true }), D, '2026-12-12'), false);
  assert.equal(C.deveAbrirBoasVindas(criarEstadoComProva(null), D, '2026-12-12'), false);
  assert.equal(C.deveAbrirBoasVindas(criarEstadoComProva('2026-11-01'), D, '2026-12-12'), false);
});

test('flag contagemBoasVindasExibida sobrevive à normalização do Store', () => {
  const st = criarEstadoComProva('2027-03-15', { boasVindasExibida: true });
  st.planos = [{ id: 'pln-1', criadoEm: '2026-12-12', plano: st.plano, disciplinas: st.disciplinas, cronogramas: {} }];
  st.planoAtivoId = 'pln-1';
  const norm = S.normalizar(st);
  assert.equal(norm.plano.contagemBoasVindasExibida, true);
});
test('personaliza a frase motivacional conforme a proximidade da prova e o estado do edital', () => {
  const hoje = C.mensagemMotivacional(C.calcular(criarEstadoComProva('2026-12-12'), D, '2026-12-12'));
  assert.equal(hoje.faixa, 'hoje');
  assert.match(hoje.frase, /chegou o dia/i);

  const semFinal = C.mensagemMotivacional(C.calcular(criarEstadoComProva('2026-12-17'), D, '2026-12-12'));
  assert.equal(semFinal.faixa, 'semana_final');
  assert.match(semFinal.frase, /última semana/i);

  const retaFinal = C.mensagemMotivacional(C.calcular(criarEstadoComProva('2026-12-26'), D, '2026-12-12'));
  assert.equal(retaFinal.faixa, 'reta_final');
  assert.match(retaFinal.frase, /revisões.*mais caem/i);

  const aceleracao = C.mensagemMotivacional(C.calcular(criarEstadoComProva('2027-01-25'), D, '2026-12-12'));
  assert.equal(aceleracao.faixa, 'aceleracao');
  assert.match(aceleracao.frase, /simulados/i);

  const construcao = C.mensagemMotivacional(C.calcular(criarEstadoComProva('2027-03-15'), D, '2026-12-12'));
  assert.equal(construcao.faixa, 'construcao');
  assert.match(construcao.frase, /consistência/i);

  const longoPrazo = C.mensagemMotivacional(C.calcular(criarEstadoComProva('2027-06-15'), D, '2026-12-12'));
  assert.equal(longoPrazo.faixa, 'longo_prazo');
  assert.match(longoPrazo.frase, /base sólida/i);

  const stFechado = criarEstadoComProva('2027-03-15');
  stFechado.disciplinas[0].topicos.forEach((t) => { t.status = 'dominado'; });
  const fechado = C.mensagemMotivacional(C.calcular(stFechado, D, '2026-12-12'));
  assert.equal(fechado.faixa, 'edital_fechado');
  assert.match(fechado.frase, /edital fechado/i);
});

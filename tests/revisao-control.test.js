'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
const { loadDomain } = require('./helpers/load-domain');
const { loadStore } = require('./helpers/load-store');
const D = loadDomain(), S = loadStore();
function state() {
  const s = S.estadoVazio();
  s.planos = [{ id: 'p1', plano: { concurso: 'Meu plano' }, disciplinas: [], cronogramas: {}, links: [] }];
  s.planoAtivoId = 'p1'; S.hidratar(s);
  s.revisoes = [{ id: 'preservada', planoId: 'p1', topicoId: 't', dataAgendada: '2026-09-30' }];
  return s;
}

test('card do plano em Planejamento não exibe mais o botão de revisões (movido ao Perfil)', () => {
  const context = { state: state(), D, esc: String, planoAtivoEntry: () => ({}), atualizacaoEditalPendente: () => null,
    fotoPlanoAtivoHtml: () => '', modoAprofundamentoControleHtml: () => '', avisoAtualizacaoPlanoHtml: () => '' };
  vm.createContext(context);
  const start = source.indexOf('  function planoAtualHtml()');
  const end = source.indexOf('  // Controle do modo aprofundamento', start);
  vm.runInContext(source.slice(start, end), context);
  const html = context.planoAtualHtml();
  const actions = html.slice(html.indexOf('class="compact-actions plano-acoes-card"'));
  for (const id of ['pl-acao-editar', 'pl-acao-edital', 'pl-acao-excluir']) assert(actions.includes('id="' + id + '"'));
  assert(!actions.includes('id="pl-acao-revisoes"'));
});

test('controle no Perfil persiste a preferência, regenera agenda e preserva revisões', () => {
  let change, regenerated = 0;
  const s = state();
  const input = { checked: false, addEventListener: (_event, fn) => { change = fn; } };
  const context = { state: s, D, m: { querySelector: sel => sel === '#pf-sugestoes-revisao' ? input : null },
    regenerarAgendaFuturas: () => { regenerated++; }, salvar: () => S.salvar(s), render() {}, toast() {} };
  const start = source.indexOf("    const pfRevisoes = m.querySelector('#pf-sugestoes-revisao');");
  const end = source.indexOf("    const pfPush = m.querySelector('#pf-lembretes-push');", start);
  vm.runInNewContext(source.slice(start, end), context);
  assert(source.includes('id="pf-sugestoes-revisao"'));
  change(); assert.equal(D.sugestoesRevisaoAtivas(S.carregar()), false);
  assert.equal(S.carregar().config.sugestoesRevisao, false);
  assert.equal(s.revisoes.length, 1); assert.equal(regenerated, 1);
  input.checked = true;
  change(); assert.equal(D.sugestoesRevisaoAtivas(S.carregar()), true);
  assert.equal(S.carregar().config.sugestoesRevisao, true);
  assert.equal(s.revisoes.length, 1); assert.equal(regenerated, 2);
});

test('teoria concluída não agenda automaticamente quando sugestões estão suspensas', () => {
  const s = state(); s.plano.sugestoesRevisao = false;
  const context = { state: s, D };
  const start = source.indexOf('  function agendarRevisoesSeNecessario(');
  const end = source.indexOf('  // No máximo 35%', start);
  vm.runInNewContext(source.slice(start, end), context);
  assert.equal(context.agendarRevisoesSeNecessario('novo-topico'), false);
  assert.equal(s.revisoes.length, 1);
});

test('preferências específicas sobrevivem à mudança de padrão no Perfil',()=>{
  const s=state();
  s.plano.sugestoesRevisao=false;
  s.config.sugestoesRevisao=true;
  assert.equal(D.sugestoesRevisaoAtivas(s),false);
  delete s.plano.sugestoesRevisao;
  assert.equal(D.sugestoesRevisaoAtivas(s),true);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./helpers/load-domain').loadDomain();
const S = require('./helpers/load-store').loadStore();

test('registro opcional aceita páginas, uma página ou um trecho sem paginação', () => {
  assert.deepEqual(D.validarMaterialEstudo('', '', '', ''), { material: null });
  assert.deepEqual(D.validarMaterialEstudo(' Apostila ', '14', '', ''), {
    material: { nome: 'Apostila', paginaInicial: 14, paginaFinal: 14 }
  });
  assert.deepEqual(D.validarMaterialEstudo('Aula', '', '', 'Até 18:30'), {
    material: { nome: 'Aula', trecho: 'Até 18:30' }
  });
  for (const args of [['', '2', '3'], ['PDF', '', '3'], ['PDF', '3', '2'], ['PDF', true, '3']]) {
    assert(D.validarMaterialEstudo(...args).erro);
  }
});

test('material sincronizado conta páginas e mostra o último progresso com conteúdo', () => {
  const initial = S.estadoVazio(), other = S.estadoVazio();
  const add = (state, id, data, materialEstudo) => state.sessoes.push({
    id, planoId: 'plano', data, duracaoMin: 20, qFeitas: 0, qCertas: 0, materialEstudo
  });
  add(initial, 'antiga', '2026-11-28', { nome: 'Apostila', paginaInicial: 5, paginaFinal: 17 });
  add(other, 'nova', '2026-11-29', { nome: 'apostila', trecho: 'Capítulo 2' });
  add(other, 'sem-progresso', '2026-11-30', { nome: 'Apostila' });
  const merged = S.mesclarEstados(initial, other);
  const summary = D.resumoMateriais(merged.sessoes);
  assert.equal(summary.registros, 3);
  assert.equal(summary.paginas, 13);
  assert.equal(summary.materiais.length, 1);
  assert.equal(summary.materiais[0].ultimoProgresso.trecho, 'Capítulo 2');
});

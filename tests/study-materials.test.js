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

test('PDF reaproveita a última posição sem somar páginas relidas', () => {
  const sessoes = [
    { id: '1', data: '2026-12-01', topicoId: 'A', materialEstudo:
      { nome: 'Apostila', paginaInicial: 1, paginaFinal: 10, totalPaginas: 20 } },
    { id: '2', data: '2026-12-02', topicoId: 'B', materialEstudo:
      { nome: 'apostila', paginaInicial: 8, paginaFinal: 12 } },
    { id: '3', data: '2026-12-03', topicoId: 'B', materialEstudo:
      { nome: 'Apostila', paginaInicial: 3, paginaFinal: 5 } }
  ];
  let resumo = D.resumoMateriais(sessoes);
  assert.equal(resumo.paginas, 12);
  assert.equal(resumo.materiais[0].totalPaginas, 20);
  assert.equal(resumo.materiais[0].ultimoProgresso.paginaFinal, 5);
  assert.equal(resumo.materiais[0].proximaPagina, 13);
  assert.equal(resumo.materiais[0].topicoId, 'B');
  sessoes.push({ id: '4', data: '2026-12-04', materialEstudo:
    { nome: 'Apostila', paginaInicial: 15, paginaFinal: 20 } });
  resumo = D.resumoMateriais(sessoes);
  assert.equal(resumo.paginas, 18);
  assert.equal(resumo.materiais[0].proximaPagina, 13);
  sessoes.push({ id: '5', data: '2026-12-05', materialEstudo:
    { nome: 'Apostila', paginaInicial: 13, paginaFinal: 14 } });
  assert.equal(D.resumoMateriais(sessoes).materiais[0].proximaPagina, null);
});

test('o total do PDF é opcional e limita as páginas da sessão', () => {
  assert.deepEqual(D.validarMaterialEstudo('PDF', '10', '20', '', '50'), {
    material: { nome: 'PDF', paginaInicial: 10, paginaFinal: 20, totalPaginas: 50 }
  });
  assert(D.validarMaterialEstudo('PDF', '10', '20', '', '19').erro);
  assert(D.validarMaterialEstudo('PDF', '', '', '', '2,5').erro);
  assert.equal(D.resumoMateriais([{ id: '1', data: '2026-12-01',
    materialEstudo: { nome: 'PDF', totalPaginas: 50 } }]).materiais[0].proximaPagina, 1);
});

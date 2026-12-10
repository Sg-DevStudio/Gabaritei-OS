const { test } = require('node:test');
const assert = require('node:assert/strict');

require('../js/notebooklm.js');
const { criarCliente } = globalThis.GabariteiNotebook;

test('lista todas as páginas e envia o PDF ao caderno recém-criado', async () => {
  const chamadas = [];
  const respostas = [
    { notebooks: [{ name: 'notebooks/cpii' }], nextPageToken: 'página/2' },
    { notebooks: [{ name: 'notebooks/segundo' }] },
    { name: 'notebooks/novo' },
    { source: { name: 'notebooks/novo/sources/pdf', state: 'PROCESSING' } },
    { state: 'ACTIVE' }
  ];
  const cliente = criarCliente('autorizacao-de-teste', async (url, opcoes) => {
    chamadas.push([new URL(url), opcoes]);
    return Response.json(respostas.shift());
  });
  assert.deepEqual((await cliente.listar()).map(c => c.name), ['notebooks/cpii', 'notebooks/segundo']);
  const caderno = await cliente.criar('Colégio Pedro II');
  const pdf = new File(['%PDF-1.7'], 'Apostila & resumo.pdf', { type: 'application/pdf' });
  const envio = await cliente.enviar(caderno.name, pdf);
  assert.equal((await cliente.fonte(envio.source.name)).state, 'ACTIVE');

  assert.equal(chamadas[1][0].searchParams.get('pageToken'), 'página/2');
  assert.equal(chamadas[2][1].body, '{"displayName":"Colégio Pedro II"}');
  const [destino, envioPdf] = chamadas[3];
  assert.equal(destino.origin, 'https://notebook.googleapis.com');
  assert.equal(destino.pathname, '/upload/v1/notebooks/novo/sources:upload');
  assert.equal(destino.searchParams.get('source.displayName'), pdf.name);
  assert.equal(envioPdf.body, pdf);
  assert.equal(envioPdf.headers['Content-Type'], 'application/pdf');
  assert.ok(chamadas.every(([, opcoes]) => opcoes.redirect === 'error'));
});

test('informa quando a API precisa ser ativada e rejeita destinos inválidos', async () => {
  const cliente = criarCliente('autorizacao-de-teste', async () => Response.json({
    error: { details: [{ reason: 'SERVICE_DISABLED' }] }
  }, { status: 403 }));
  await assert.rejects(cliente.listar(), /precisa ser ativada/);
  assert.throws(() => cliente.enviar('../fora-da-api'), /caderno válido/);
  assert.throws(() => cliente.fonte('https://example.com/arquivo'), /fonte válida/);
});

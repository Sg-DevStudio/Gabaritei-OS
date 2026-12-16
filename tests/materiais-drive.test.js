'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

require('../js/materiais-drive.js');
const M = globalThis.GabariteiMateriais;
const { loadStore } = require('./helpers/load-store');

test('restaura conexão na mesma sessão e nunca transfere o acesso para outra conta', () => {
  const dados = new Map();
  const storage = { getItem: k => dados.get(k) || null, setItem: (k, v) => dados.set(k, v), removeItem: k => dados.delete(k) };
  const source = fs.readFileSync(path.join(__dirname, '../js/materiais-drive.js'), 'utf8');
  function criar() { const c = { sessionStorage: storage }; c.globalThis = c; vm.runInNewContext(source, c); return c.GabariteiMateriais; }
  const primeiro = criar();
  primeiro.identificarUsuarioDrive('conta-a');
  primeiro.definirSessaoDrive('token-teste', 'pasta-teste');
  const recarregado = criar();
  recarregado.identificarUsuarioDrive('conta-a');
  assert.equal(recarregado.driveConectado(), true);
  assert.equal(recarregado.obterSessaoDrive().pastaId, 'pasta-teste');
  recarregado.identificarUsuarioDrive('conta-b');
  assert.equal(recarregado.driveConectado(), false);
});

function carregarPdfLib() {
  if (!globalThis.PDFLib) {
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../assets/vendor/pdf-lib-1.17.1.min.js'), 'utf8'));
  }
  return globalThis.PDFLib;
}

test('vincula e reutiliza o mesmo PDF em múltiplos planos sem duplicar e acompanha leitura', () => {
  const mat = M.criarMaterial({
    nome: 'Aula 03 — Poderes Administrativos.pdf',
    totalPaginas: 40,
    tamanhoBytes: 102400,
    planoId: 'plano-cpii',
    disciplinaId: 'dir-adm',
    topicoId: 'top-poderes',
  });
  assert.equal(M.contarPlanosVinculados(mat), 1);
  M.vincularMaterial(mat, { planoId: 'plano-ufrj', disciplinaId: 'dir-adm', topicoId: 'top-poderes-ufrj' });
  M.vincularMaterial(mat, { planoId: 'plano-ufrj', disciplinaId: 'dir-adm', topicoId: 'top-poderes-ufrj' });
  assert.equal(M.contarPlanosVinculados(mat), 2);
  assert.equal(M.materiaisDoTopico([mat], 'plano-ufrj', 'dir-adm', 'top-poderes-ufrj').length, 1);

  M.registrarLeitura(mat, 10, 40);
  const prog = M.progressoLeitura(mat);
  assert.equal(prog.paginaAtual, 10);
  assert.equal(prog.pct, 2);

  M.desvincularMaterial(mat, { planoId: 'plano-ufrj', disciplinaId: 'dir-adm', topicoId: 'top-poderes-ufrj' });
  assert.equal(M.contarPlanosVinculados(mat), 1);
});

test('cliente Google Drive cria pasta Gabaritei OS/Materiais, envia, detecta conflito e atualiza PDF', async () => {
  const chamadas = [];
  const respostas = [
    Response.json({ files: [] }),
    Response.json({ id: 'pasta_raiz_12345', name: 'Gabaritei OS' }),
    Response.json({ files: [{ id: 'pasta_mat_67890', name: 'Materiais' }] }),
    Response.json({ id: 'file_abc12345', name: 'Aula.pdf', size: '8', modifiedTime: '2026-12-11T10:00:00Z' }),
    Response.json({ id: 'file_abc12345', modifiedTime: '2026-12-11T11:00:00Z' }),
    Response.json({ id: 'file_abc12345', name: 'Aula.pdf', size: '9', modifiedTime: '2026-12-11T11:05:00Z' }),
  ];
  const cliente = M.criarClienteDrive('token-teste', async (url, opts) => {
    chamadas.push({ url: new URL(url), opts });
    return respostas.shift();
  });

  const pastaId = await cliente.garantirPasta();
  assert.equal(pastaId, 'pasta_mat_67890');
  const enviado = await cliente.enviarNovoPdf(new Uint8Array([37, 80, 68, 70]), 'Aula.pdf', pastaId);
  assert.equal(enviado.id, 'file_abc12345');

  await assert.rejects(
    cliente.atualizarPdf('file_abc12345', new Uint8Array([37, 80, 68, 70]), {
      modifiedTimeEsperado: '2026-12-11T10:00:00Z',
    }),
    (err) => err && err.codigo === 'CONFLITO_VERSAO',
  );
  const forca = await cliente.atualizarPdf('file_abc12345', new Uint8Array([37, 80, 68, 70]), { forcar: true });
  assert.equal(forca.modifiedTime, '2026-12-11T11:05:00Z');
  assert.ok(chamadas.every((c) => c.opts.redirect === 'error'));
});

test('pasta da disciplina é criada dentro de Materiais e reutilizada quando existe', async () => {
  const chamadas = [];
  const respostas = [Response.json({ files: [] }), Response.json({ id: 'disc_12345678' }), Response.json({ files: [{ id: 'disc_12345678' }] })];
  const cliente = M.criarClienteDrive('teste', async (url, opts) => { chamadas.push({ url: new URL(url), opts }); return respostas.shift(); });
  assert.equal(await cliente.garantirPastaDisciplina('materiais_123', 'Direito Administrativo'), 'disc_12345678');
  assert.deepEqual(JSON.parse(chamadas[1].opts.body).parents, ['materiais_123']);
  assert.equal(await cliente.garantirPastaDisciplina('materiais_123', 'Direito Administrativo'), 'disc_12345678');
  assert.equal(chamadas.length, 3);
});

test('aplicarMarcacoesNoPdf grava marca-texto, sublinhado, caneta e nota real dentro do arquivo PDF', async () => {
  const PDFLib = carregarPdfLib();
  const baseDoc = await PDFLib.PDFDocument.create();
  baseDoc.addPage([595, 842]);
  baseDoc.addPage([595, 842]);
  const baseBytes = await baseDoc.save();

  const editadoBytes = await M.aplicarMarcacoesNoPdf(
    baseBytes,
    [
      { id: 'a1', pagina: 1, tipo: 'highlight', cor: '#FACC15', rects: [{ x: 0.1, y: 0.2, w: 0.5, h: 0.03 }] },
      { id: 'a2', pagina: 1, tipo: 'underline', cor: '#2454D6', rects: [{ x: 0.1, y: 0.3, w: 0.4, h: 0.02 }] },
      {
        id: 'a3',
        pagina: 1,
        tipo: 'ink',
        cor: '#4ADE80',
        pontos: [
          [0.1, 0.4],
          [0.2, 0.42],
          [0.3, 0.41],
        ],
      },
      {
        id: 'a4',
        pagina: 1,
        tipo: 'note',
        x: 0.85,
        y: 0.25,
        nota: 'Cobrança de multa não tem autoexecutoriedade.',
      },
    ],
    PDFLib,
  );

  assert.ok(editadoBytes.length > baseBytes.length);
  const recarregado = await PDFLib.PDFDocument.load(editadoBytes);
  assert.equal(recarregado.getPageCount(), 2);
  const annots = recarregado.getPages()[0].node.lookup(PDFLib.PDFName.of('Annots'));
  assert.ok(annots && annots.size() >= 1, 'PDF editado deve conter anotação nativa /Text');
});

test('Store persiste e mescla state.materiais entre aparelhos', () => {
  const S = loadStore();
  const st = S.estadoVazio();
  const m1 = M.criarMaterial({
    nome: 'PDF 1.pdf',
    totalPaginas: 12,
    planoId: 'p1',
    disciplinaId: 'd1',
    topicoId: 't1',
  });
  st.materiais.push(m1);
  assert.equal(S.salvar(st).ok, true);
  const loaded = S.carregar();
  assert.equal(loaded.materiais.length, 1);
  assert.equal(loaded.materiais[0].nome, 'PDF 1.pdf');

  const outro = S.estadoVazio();
  const m2 = M.criarMaterial({
    nome: 'PDF 2.pdf',
    totalPaginas: 20,
    planoId: 'p1',
    disciplinaId: 'd1',
    topicoId: 't2',
  });
  outro.materiais.push(m2);
  const mesclado = S.mesclarEstados(loaded, outro);
  assert.equal(mesclado.materiais.length, 2);
});
test('pular ao final e voltar não infla o progresso', () => {
  const mat = M.criarMaterial({ totalPaginas: 100 });
  assert.equal(M.progressoLeitura(mat).pct, 0);
  for (const n of [1, 100, 100, 2]) M.registrarLeitura(mat, n, 100);
  assert.equal(M.progressoLeitura(mat).pct, 3);
  assert.equal(M.progressoLeitura(mat).paginaAtual, 2);
});

test('primeira edição cria cópia e a segunda atualiza só a cópia com a versão esperada', async () => {
  const mat = M.criarMaterial({ nome: 'Teste.pdf', driveFileId: 'original' });
  const cliente = {
    enviarNovoPdf: async () => ({ id: 'copia', modifiedTime: 'v1' }),
    atualizarPdf: async (id, _, op) => {
      assert.equal(id, 'copia');
      assert.equal(op.modifiedTimeEsperado, 'v1');
      return { id, modifiedTime: 'v2' };
    },
  };
  for (let i = 0; i < 2; i++) await M.enviarVersao(mat, [1], [0], cliente, 'pasta', () => {});
  assert.equal(mat.driveOriginalId, 'original');
  assert.equal(mat.driveModifiedTime, 'v2');
});

test('falha remota preserva original e permite repetir sem novo envio da base', async () => {
  const mat = M.criarMaterial({ nome: 'Teste.pdf' });
  let n = 0;
  const cliente = {
    enviarNovoPdf: async () => {
      if (++n === 2) throw Error('offline');
      return { id: 'id' + n, modifiedTime: 'v1' };
    },
  };
  const salvar = () => M.enviarVersao(mat, [1], [0], cliente, 'pasta', () => {});
  await assert.rejects(salvar(), /offline/);
  await salvar();
  assert.equal(mat.driveOriginalId, 'id1');
  assert.equal(mat.driveFileId, 'id3');
});

test('sugere por tópico mesmo com arquivo de nome genérico e identifica cópias', async () => {
  const m = M.criarMaterial({ nome: 'Aula 1', planoId: 'p', disciplinaId: 'd', topicoId: 't' });
  const planos = [{ id: 'p', disciplinas: [{ id: 'd', topicos: [{ id: 't', nome: 'Licitações e contratos' }] }] }];
  assert.equal(M.relevancia(m, 'licitacoes E CONTRATOS', planos), 1);
  assert.equal(M.relevancia(m, 'Direito penal', planos), 0);
  assert.notEqual(await M.assinaturaPdf(Uint8Array.of(1)), await M.assinaturaPdf(Uint8Array.of(2)));
});

test('combina páginas e anotações de dois dispositivos sem devolver uma nota apagada', () => {
  const S = loadStore(),
    a = S.estadoVazio(),
    b = S.estadoVazio();
  const m = M.criarMaterial({ nome: 'Teste', totalPaginas: 40 });
  a.materiais = [{ ...m, paginasLidas: [1, 3], marcacoes: [{ id: 'a' }], marcacoesRemovidas: ['c'] }];
  b.materiais = [{ ...m, paginasLidas: [1, 2], marcacoes: [{ id: 'b' }, { id: 'c' }] }];
  const unido = S.mesclarEstados(a, b).materiais[0];
  assert.deepEqual(Array.from(unido.paginasLidas), [1, 2, 3]);
  assert.deepEqual(Array.from(unido.marcacoes, (x) => x.id).sort(), ['a', 'b']);
});

test('backup no Drive transmite JSON e mantém PDFs com o tipo correto', async () => {
  const cliente = M.criarClienteDrive('teste', async (url, opts) => {
    const corpo = new TextDecoder().decode(opts.body);
    assert.match(corpo, /application\/json/);
    assert.doesNotMatch(corpo, /application\/pdf/);
    return Response.json({ id: 'backup' });
  });
  await cliente.enviarNovoPdf(new TextEncoder().encode('{}'), 'estudo.json', 'pasta', 'application/json');
});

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

test('endereços de materiais aceitam HTTPS sem credenciais', () => {
  assert.equal(M.urlMaterialSegura(' https://aulas.example/tema?q=1#video '), 'https://aulas.example/tema?q=1#video');
  for (const url of ['http://aulas.example/tema', 'https:aulas.example', '/tema', 'javascript:alert(1)',
    'data:text/plain,aula', 'https://usuario@aulas.example/tema', 'https://:segredo@aulas.example']) {
    assert.equal(M.urlMaterialSegura(url), '');
  }
});

test('classifica uma videoaula no vínculo do assunto e preserva o link antigo nos demais', () => {
  const S = loadStore();
  const estado = S.estadoVazio();
  const material = { ...M.criarMaterial({ id: 'aula-1', nome: 'Aula' }), url: 'https://aulas.example/tema', favorito: true };
  const original = { planoId: 'plano-a', disciplinaId: 'disc-a', topicoId: 'assunto-a' };
  const novo = { planoId: 'plano-b', disciplinaId: 'disc-b', topicoId: 'assunto-b' };
  M.vincularMaterial(material, original);
  M.vincularMaterial(material, novo);
  const backupAntigo = structuredClone(material);
  for (let i = 0; i < 2; i++) M.vincularMaterial(material, { ...novo, tipo: 'videoaula' });

  estado.materiais.push(material);
  assert.equal(S.salvar(estado).ok, true);
  const salvo = S.carregar().materiais[0];
  assert.equal(salvo.url, backupAntigo.url);
  assert.equal(salvo.favorito, true);
  assert.equal(salvo.vinculos.length, 2);
  assert.deepEqual(salvo.vinculos[0], backupAntigo.vinculos[0]);
  assert.equal(salvo.vinculos[1].tipo, 'videoaula');

  M.desvincularMaterial(salvo, novo);
  assert.deepEqual(salvo.vinculos, [backupAntigo.vinculos[0]]);
  assert.equal(salvo.url, backupAntigo.url);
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

test('edi\u00e7\u00f5es reutilizam o PDF existente e levam a \u00faltima vers\u00e3o confirmada', async () => {
  const mat = M.criarMaterial({ nome: 'Teste.pdf', driveFileId: 'original', driveModifiedTime: 'v0' });
  const versoes = [];
  const cliente = {
    salvarEdicaoPdf: async (material, _, __, anterior) => {
      assert.equal(material.driveFileId, 'original');
      versoes.push(anterior);
      return { id: material.driveFileId, modifiedTime: 'v' + versoes.length };
    },
  };
  for (let i = 0; i < 2; i++) await M.enviarVersao(mat, [1], [0], cliente, 'pasta', () => {});
  assert.equal(mat.driveFileId, 'original');
  assert.deepEqual(versoes, ['v0', 'v1']);
});

test('falha remota preserva o ID e repete sem criar outro PDF', async () => {
  const mat = M.criarMaterial({ nome: 'Teste.pdf' });
  let uploads = 0;
  let edicoes = 0;
  const cliente = {
    enviarNovoPdf: async () => {
      uploads++;
      return { id: 'original', modifiedTime: 'v1' };
    },
    salvarEdicaoPdf: async (material, _, __, anterior) => {
      assert.equal(material.driveFileId, 'original');
      assert.equal(anterior, 'v1');
      if (++edicoes === 1) throw Error('offline');
      return { id: 'original', modifiedTime: 'v2' };
    },
  };
  const salvar = () => M.enviarVersao(mat, [1], [0], cliente, 'pasta', () => {});
  await assert.rejects(salvar(), /offline/);
  await salvar();
  assert.equal(uploads, 1);
  assert.equal(mat.driveFileId, 'original');
  assert.equal(mat.driveModifiedTime, 'v2');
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

test('listarPdfsArvore inclui subpastas de disciplinas e deduplica por ID sem ampliar permissões', async () => {
  const respostas = [
    Response.json({ files: [{ id: 'pdf_raiz_1234', name: 'Raiz.pdf', size: '100', modifiedTime: '2026-12-20T10:00:00Z' }] }),
    Response.json({ files: [{ id: 'sub_por_1234', name: 'Língua Portuguesa' }] }),
    Response.json({
      files: [
        { id: 'pdf_por_5678', name: 'Aula 04.pdf', size: '200', modifiedTime: '2026-12-22T09:00:00Z' },
        { id: 'pdf_raiz_1234', name: 'Raiz.pdf', size: '100', modifiedTime: '2026-12-20T10:00:00Z' },
      ],
    }),
  ];
  const cliente = M.criarClienteDrive('token-teste', async () => respostas.shift());
  const lista = await cliente.listarPdfsArvore('pasta_materiais_1');
  assert.equal(lista.length, 2);
  assert.equal(lista[0].id, 'pdf_por_5678');
  assert.equal(lista[0].pasta, 'Língua Portuguesa');
  assert.equal(lista[1].id, 'pdf_raiz_1234');
  assert.equal(lista[1].pasta, '');
});

test('vincularDoDrive evita duplicação por ID ou nome local sem Drive e preserva recorte e cobertura', () => {
  const S = loadStore();
  const estado = S.estadoVazio();
  const localExistente = M.criarMaterial({
    id: 'mat_local_1',
    nome: 'Gran - Classes gramaticais',
    totalPaginas: 125,
    planoId: 'pln-1',
    disciplinaId: 'POR',
    topicoId: 'POR-05',
  });
  estado.materiais.push(localExistente);

  // 1) Reconcilia PDF existente sem driveFileId pelo nome sem criar duplicata
  const r1 = M.vincularDoDrive(
    estado.materiais,
    { id: '1FT-j-VP7s6_kyvGAUl6X00diOYQUob-v', name: 'Gran - Classes gramaticais.pdf', size: 123456 },
    { planoId: 'pln-1', disciplinaId: 'POR', topicoId: 'POR-05' },
  );
  assert.equal(r1.reutilizado, true);
  assert.equal(estado.materiais.length, 1);
  assert.equal(estado.materiais[0].driveFileId, '1FT-j-VP7s6_kyvGAUl6X00diOYQUob-v');

  // 2) Vincula novo PDF do Drive com recorte de páginas e reutiliza pelo driveFileId em segundo tópico
  const r2 = M.vincularDoDrive(
    estado.materiais,
    { id: '1mElZ4pA3ZX2B4BJEaurZNw_Why9w16Q5', name: 'Aula 02 - Atos Administrativos.pdf', size: 2223112, totalPaginas: 101 },
    { planoId: 'pln-1', disciplinaId: 'ADM', topicoId: 'ADM-04', recorte: 'p. 32–41 · Anulação, revogação e convalidação' },
  );
  assert.equal(r2.reutilizado, false);
  assert.equal(estado.materiais.length, 2);
  const r3 = M.vincularDoDrive(
    estado.materiais,
    { id: '1mElZ4pA3ZX2B4BJEaurZNw_Why9w16Q5', name: 'Aula 02 - Atos Administrativos.pdf' },
    { planoId: 'pln-1', disciplinaId: 'ADM', topicoId: 'ADM-03' },
  );
  assert.equal(r3.reutilizado, true);
  assert.equal(estado.materiais.length, 2);
  assert.equal(r3.material.vinculos.length, 2);
  assert.equal(r3.material.vinculos[0].recorte, 'p. 32–41 · Anulação, revogação e convalidação');

  // 3) Cobertura de videoaula ('modulo' / 'parcial') e recorte persistem no Store
  const mod = { ...M.criarMaterial({ id: 'vid-mod', nome: 'Introdução II (13 aulas)' }), url: 'https://www.grancursosonline.com.br/aula' };
  M.vincularMaterial(mod, { planoId: 'pln-1', disciplinaId: 'ADM', topicoId: 'ADM-01', tipo: 'videoaula', cobertura: 'modulo', recorte: '13 aulas' });
  estado.materiais.push(mod);
  assert.equal(S.salvar(estado).ok, true);
  const carregado = S.carregar();
  const modSalvo = carregado.materiais.find((x) => x.id === 'vid-mod');
  assert.equal(modSalvo.vinculos[0].cobertura, 'modulo');
  assert.equal(modSalvo.vinculos[0].recorte, '13 aulas');
});

test('baixarPdf orienta claramente quando arquivo do Drive não está acessível sob drive.file', async () => {
  const cliente = M.criarClienteDrive('token-teste', async () => new Response('', { status: 404 }));
  await assert.rejects(
    cliente.baixarPdf('1YuUUehkXAxmLHyxBX77NlEh704YhEuk1'),
    /permissão atual do Google Drive/i,
  );
});

test('extrairSubtopicosPaginas e paginaInicialDoVinculo preservam recortes, edital e aulas complementares', () => {
  const subs = M.extrairSubtopicosPaginas('7.1. Anulação (p.32); 7.2. Revogação (p.34); 7.3. Convalidação (p.35)');
  assert.deepEqual(subs, [
    { titulo: '7.1. Anulação', pagina: 32 },
    { titulo: '7.2. Revogação', pagina: 34 },
    { titulo: '7.3. Convalidação', pagina: 35 },
  ]);
  const pdf = M.criarMaterial({ nome: 'Aula 02 - Atos', totalPaginas: 101 });
  M.vincularMaterial(pdf, {
    planoId: 'pln-1',
    disciplinaId: 'ADM',
    topicoId: 'ADM-04',
    editalRef: 'TRF2-421: Dir. Adm. 3 | IFF-GP: DAD-04',
    subtopicos: subs,
  });
  assert.equal(M.paginaInicialDoVinculo(pdf, pdf.vinculos[0]), 32);
  M.registrarLeitura(pdf, 41, 101);
  assert.equal(M.paginaInicialDoVinculo(pdf, pdf.vinculos[0]), 41);

  const aula = { ...M.criarMaterial({ nome: 'Aula 72 — Orações Coordenadas' }), url: 'https://www.grancursosonline.com.br/a72' };
  M.vincularMaterial(aula, {
    planoId: 'pln-1',
    disciplinaId: 'POR',
    topicoId: 'POR-07',
    tipo: 'videoaula',
    aulasExtras: [
      { titulo: 'Aula 73 — Coordenadas II', url: 'https://www.grancursosonline.com.br/a73' },
      { titulo: 'Insegura', url: 'javascript:alert(1)' },
    ],
  });
  assert.equal(aula.vinculos[0].aulasExtras.length, 1);
  assert.equal(aula.vinculos[0].aulasExtras[0].titulo, 'Aula 73 — Coordenadas II');
});

test('card de PDF em Materiais permanece limpo sem chips de subtópicos e preserva página inicial', () => {
  const uiSource = fs.readFileSync(path.join(__dirname, '../js/questoes-ia-ui.js'), 'utf8');
  const cssSource = fs.readFileSync(path.join(__dirname, '../css/styles.css'), 'utf8');
  assert.doesNotMatch(uiSource, /mat-subtopicos-chips|mat-subtopico-chip|mat-pdf-recorte/);
  assert.doesNotMatch(cssSource, /\.mat-subtopicos-chips|\.mat-subtopico-chip|\.mat-pdf-recorte/);
  assert.match(uiSource, /paginaInicialDoVinculo/);
  assert.match(uiSource, /data-mat-abrir-pag="/);
});

test('Trilha resolve vídeos de questões comentadas tanto com prefixo plano: quanto sem prefixo', () => {
  const trilhaSrc = fs.readFileSync(path.join(__dirname, '../js/trilha.js'), 'utf8');
  const ctx = { window: {}, URL, console };
  ctx.window = ctx;
  vm.runInNewContext(trilhaSrc, ctx);
  const st = {
    plano: { concurso: 'TRF2 + IFF' },
    disciplinas: [{ id: 'ADM', nome: 'Direito Administrativo', topicos: [{ id: 'ADM-02', nome: 'Organização Administrativa' }] }],
    links: [
      { id: 'v1', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'ADM:ADM-02', nome: 'Vídeo sem prefixo', url: 'https://example.invalid/v1' },
      { id: 'v2', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'plano:ADM:ADM-02', nome: 'Vídeo com prefixo', url: 'https://example.invalid/v2' },
    ],
  };
  const res = ctx.Trilha.opcoesTopico(st, 'ADM', 'Direito Administrativo', 'ADM-02', 'Organização Administrativa');
  const encontrados = (res.subtopicos[0]?.links || []).filter((l) => l.formato === 'video_comentado');
  assert.equal(encontrados.length, 2);
});

test('tela inicial Hoje evita redundância entre Abrir PDF na faixa rápida e Retomar PDF', () => {
  const inicioSrc = fs.readFileSync(path.join(__dirname, '../js/inicio-layout.js'), 'utf8');
  const bibSrc = fs.readFileSync(path.join(__dirname, '../js/biblioteca.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  assert.match(inicioSrc, /data-bloco-abrir-pdf/);
  assert.match(inicioSrc, /mostrarCtaPdf/);
  assert.match(bibSrc, /!document\.querySelector\('\[data-bloco-abrir-pdf\]'\)/);
  assert.match(appSrc, /cardAvisoCompararHtml[\s\S]{0,200}horasParaComparar\(\)/);
});

test('PDF recém-vinculado sem driveModifiedTime captura baseline no download e salva 2 marcações seguidas no mesmo fileId (Drive v3)', async () => {
  const baseBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 1]);
  const edit1Bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 2]);
  const edit2Bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 3]);
  const hashBase = await M.assinaturaPdf(baseBytes);
  const hash1 = await M.assinaturaPdf(edit1Bytes);
  const hash2 = await M.assinaturaPdf(edit2Bytes);

  const estadoDrive = {
    id: '1abcDEFghIJK123456',
    modifiedTime: '2026-12-22T14:00:00.000Z',
    headRevisionId: 'rev-1',
    sha256Checksum: hashBase,
    appProperties: {},
    keepForeverCalls: 0,
    patchCalls: 0,
    bytes: baseBytes,
  };

  const cliente = M.criarClienteDrive('token-teste', async (url, opts) => {
    const u = new URL(url);
    if (opts.method === 'GET' && u.searchParams.get('alt') === 'media') {
      return new Response(estadoDrive.bytes, { status: 200 });
    }
    if (opts.method === 'GET' && u.pathname.endsWith('/files/' + estadoDrive.id)) {
      assert.match(u.searchParams.get('fields') || '', /modifiedTime/);
      assert.match(u.searchParams.get('fields') || '', /headRevisionId/);
      assert.match(u.searchParams.get('fields') || '', /sha256Checksum/);
      return Response.json({
        id: estadoDrive.id,
        modifiedTime: estadoDrive.modifiedTime,
        headRevisionId: estadoDrive.headRevisionId,
        appProperties: estadoDrive.appProperties,
        sha256Checksum: estadoDrive.sha256Checksum,
      });
    }
    if (opts.method === 'PATCH' && u.pathname.includes('/revisions/')) {
      estadoDrive.keepForeverCalls++;
      return Response.json({ id: estadoDrive.headRevisionId, keepForever: true });
    }
    if (opts.method === 'PATCH' && u.pathname.includes('/upload/drive/v3/files/')) {
      estadoDrive.patchCalls++;
      assert.match(u.searchParams.get('fields') || '', /modifiedTime/);
      assert.match(u.searchParams.get('fields') || '', /sha256Checksum/);
      const isFirst = estadoDrive.patchCalls === 1;
      estadoDrive.modifiedTime = isFirst ? '2026-12-22T14:05:00.000Z' : '2026-12-22T14:06:00.000Z';
      estadoDrive.headRevisionId = isFirst ? 'rev-2' : 'rev-3';
      estadoDrive.sha256Checksum = isFirst ? hash1 : hash2;
      estadoDrive.appProperties = { gabariteiBase: 'rev-1' };
      return Response.json({
        id: estadoDrive.id,
        modifiedTime: estadoDrive.modifiedTime,
        headRevisionId: estadoDrive.headRevisionId,
        sha256Checksum: estadoDrive.sha256Checksum,
      });
    }
    throw new Error('Chamada inesperada: ' + opts.method + ' ' + url);
  });

  // Cenário A: PDF recém-vinculado sem driveModifiedTime prévio
  const mat = M.criarMaterial({
    nome: 'NEAF - Coesao e Coerencia',
    driveFileId: estadoDrive.id,
    driveModifiedTime: '',
  });
  const baixado = await cliente.baixarBasePdf(mat);
  assert.deepEqual(baixado, baseBytes);
  assert.equal(mat.driveModifiedTime, '2026-12-22T14:00:00.000Z');

  // 1ª e 2ª marcações consecutivas salvam no mesmo fileId sem falso conflito
  await M.enviarVersao(mat, edit1Bytes, baseBytes, cliente, 'pasta', () => {});
  assert.equal(mat.driveFileId, estadoDrive.id);
  assert.equal(mat.driveModifiedTime, '2026-12-22T14:05:00.000Z');
  assert.equal(estadoDrive.keepForeverCalls, 1);

  await M.enviarVersao(mat, edit2Bytes, baseBytes, cliente, 'pasta', () => {});
  assert.equal(mat.driveFileId, estadoDrive.id);
  assert.equal(mat.driveModifiedTime, '2026-12-22T14:06:00.000Z');
  assert.equal(estadoDrive.patchCalls, 2);
  assert.equal(estadoDrive.keepForeverCalls, 1);
});

test('salvarEdicaoPdf sem versao prévia aceita quando SHA-256 remoto bate com base e bloqueia conflito real', async () => {
  const baseBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 11]);
  const editBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 22]);
  const outroRemotoBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 99]);
  const hashBase = await M.assinaturaPdf(baseBytes);
  const hashEdit = await M.assinaturaPdf(editBytes);
  const hashOutro = await M.assinaturaPdf(outroRemotoBytes);

  // Caso 1: rascunho já na fila com driveModifiedTime vazio, mas arquivo no Drive ainda é idêntico à base
  let remotoHash = hashBase;
  const cliente = M.criarClienteDrive('token-teste', async (url, opts) => {
    const u = new URL(url);
    if (opts.method === 'GET') {
      return Response.json({
        id: '1fileSemVersao1234',
        modifiedTime: '2026-12-22T12:00:00.000Z',
        headRevisionId: 'rev-base',
        appProperties: {},
        sha256Checksum: remotoHash,
      });
    }
    if (opts.method === 'PATCH' && u.pathname.includes('/revisions/')) {
      return Response.json({ id: 'rev-base', keepForever: true });
    }
    if (opts.method === 'PATCH') {
      return Response.json({
        id: '1fileSemVersao1234',
        modifiedTime: '2026-12-22T12:10:00.000Z',
        headRevisionId: 'rev-2',
        sha256Checksum: hashEdit,
      });
    }
    throw new Error('Chamada inesperada');
  });

  const mat = M.criarMaterial({ nome: 'NEAF.pdf', driveFileId: '1fileSemVersao1234', driveModifiedTime: '' });
  await M.enviarVersao(mat, editBytes, baseBytes, cliente, 'pasta', () => {});
  assert.equal(mat.driveModifiedTime, '2026-12-22T12:10:00.000Z');

  // Caso 2: sem versão prévia e arquivo remoto foi alterado por fora -> mantém proteção contra conflito
  remotoHash = hashOutro;
  const matConflito = M.criarMaterial({ nome: 'NEAF.pdf', driveFileId: '1fileSemVersao1234', driveModifiedTime: '' });
  await assert.rejects(
    M.enviarVersao(matConflito, editBytes, baseBytes, cliente, 'pasta', () => {}),
    /O PDF mudou no Drive/i,
  );
});

test('portal NotebookLM mantém dialog conectado em document.body e interativo sobre o leitor em qualquer tela', () => {
  const qiaSrc = fs.readFileSync(path.join(__dirname, '../js/questoes-ia-ui.js'), 'utf8');
  const bibSrc = fs.readFileSync(path.join(__dirname, '../js/biblioteca.js'), 'utf8');
  const readerSrc = fs.readFileSync(path.join(__dirname, '../js/pdf-reader-ui.js'), 'utf8');

  // Simula DOM mínimo onde showModal() exige isConnected === true (comportamento real de HTMLDialogElement)
  const bodyChildren = [];
  const doc = {
    body: {
      children: bodyChildren,
      appendChild(el) {
        if (el.parentElement && el.parentElement.children) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
        }
        el.parentElement = doc.body;
        el.isConnected = true;
        bodyChildren.push(el);
        return el;
      },
    },
    querySelectorAll() { return []; },
    createElement(tag) {
      const attrs = new Map();
      const el = {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        innerHTML: '',
        inert: true,
        open: false,
        isConnected: false,
        parentElement: null,
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        removeAttribute(k) { attrs.delete(k); },
        showModal() {
          if (!this.isConnected) {
            throw new Error("Failed to execute 'showModal' on 'HTMLDialogElement': The element is not in a Document.");
          }
          this.open = true;
        },
        close() { this.open = false; },
        remove() {
          this.isConnected = false;
          this.parentElement = null;
          const idx = bodyChildren.indexOf(this);
          if (idx >= 0) bodyChildren.splice(idx, 1);
        },
      };
      return el;
    },
  };

  let arquivoRecebido = null;
  const ctx = {
    document: doc,
    window: null,
    WeakMap,
    URL,
    console,
    addEventListener() {},
    removeEventListener() {},
    GabariteiNotebook: {
      render: () => '<section class="notebook-pdf"></section>',
      ligar: () => ({
        definirArquivo(f) { arquivoRecebido = f; },
        definirLote() {},
      }),
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(qiaSrc, ctx);

  // 1) Abrir NotebookLM sem nunca montar #cadernos (ex.: vindo de #inicio ou #planejamento)
  const fakePdf = { name: 'NEAF - Coesao.pdf', size: 1234 };
  const dlg = ctx.QuestoesIAUI.abrirNotebook({
    file: fakePdf,
    material: { id: 'm1' },
    usuario: () => ({ uid: 'u1' }),
    autorizarNotebook: async () => 'tok',
    salvarEstado: () => {},
    notificar: () => {},
  });
  assert.ok(dlg);
  assert.equal(dlg.isConnected, true);
  assert.equal(dlg.parentElement, doc.body);
  assert.equal(dlg.open, true);
  assert.equal(dlg.inert, false);
  assert.equal(dlg.getAttribute('aria-hidden'), null);
  assert.equal(arquivoRecebido, fakePdf);

  // 2) Simula dialog desconectado e marcado inert por re-render -> reanexa e abre sem erro
  dlg.close();
  dlg.remove();
  dlg.inert = true;
  dlg.setAttribute('aria-hidden', 'true');
  const dlg2 = ctx.QuestoesIAUI.abrirNotebook({
    file: fakePdf,
    usuario: () => ({ uid: 'u1' }),
    notificar: () => {},
  });
  assert.equal(dlg2.isConnected, true);
  assert.equal(dlg2.open, true);
  assert.equal(dlg2.inert, false);
  assert.equal(dlg2.getAttribute('aria-hidden'), null);

  // 3) Confirma integração em biblioteca.js (sem redirecionar para #cadernos) e pdf-reader-ui.js (sem aplicar inert ao dialog)
  assert.match(bibSrc, /QuestoesIAUI\.abrirNotebook/);
  assert.match(readerSrc, /el\.id === 'qia-notebook-pdf'/);
});

test('grade de PDFs por tópico usa pequenos cadernos lado a lado com lombada, progresso e desvincular separado', () => {
  const qiaSrc = fs.readFileSync(path.join(__dirname, '../js/questoes-ia-ui.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '../css/styles.css'), 'utf8');

  assert.match(qiaSrc, /class="info"[^>]*data-mat-abrir="[^>]*data-mat-abrir-pag="[^>]*aria-label="Abrir PDF/);
  assert.match(qiaSrc, /class="icon" aria-hidden="true" viewBox="0 0 36 44"/);
  assert.match(qiaSrc, /class="prog"/);
  assert.match(qiaSrc, /popovertarget=.*[\s\S]*class="sheet" popover[\s\S]*removerVinculo\(mat, 'Desvincular PDF'/);
  assert.match(cssSrc, /@container \(min-width:472px\) and \(max-width:953px\).*repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(cssSrc, /@container \(max-width:471px\)[\s\S]*\.cadpdf \.file\+\.file/);
  assert.match(cssSrc, /\.cadpdf :focus-visible/);
});

test('Caderno de questões renderiza vídeo comentado como mini player 16:9 sem iframe em massa e abre modal incorporável', () => {
  const trilhaSrc = fs.readFileSync(path.join(__dirname, '../js/trilha.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '../css/styles.css'), 'utf8');
  const ctx = { window: {}, document: {}, URL };
  ctx.window = ctx;
  vm.runInNewContext(trilhaSrc, ctx);

  const state = {
    planoAtivoId: 'p1',
    plano: { id: 'p1', concurso: 'TRF2 - Técnico Judiciário - Área Administrativa' },
    disciplinas: [
      { id: 'POR', nome: 'Língua Portuguesa', topicos: [{ id: 'POR-01', nome: 'Compreensão e interpretação de textos' }] },
    ],
    links: [
      { id: 'l-gran', tipo: 'trilha', topicoChave: 'plano:POR:POR-01', nome: 'Gran', url: 'https://questoes.grancursosonline.com.br/questoes?assunto=123' },
      { id: 'l-vid', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'plano:POR:POR-01', nome: 'PORTUGUÊS / TREINAMENTO COM QUESTÕES (Décio Terror, 212.8 min) · Décio Terror', url: 'https://www.youtube.com/watch?v=oqlx-bHd8Ps' },
      { id: 'l-ext', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'plano:POR:POR-01', nome: 'Vídeo externo sem embed', url: 'https://exemplo.org/aula-comentada' },
    ],
  };

  const html = ctx.Trilha.render(state);
  // Não carrega iframes na listagem (evita players em massa e autoplay)
  assert.doesNotMatch(html, /<iframe/i);
  // Mini player 16:9 com miniatura YouTube, botão de play e título completo acessível
  assert.match(html, /class="caderno-video-mini"/);
  assert.match(html, /https:\/\/i\.ytimg\.com\/vi\/oqlx-bHd8Ps\/mqdefault\.jpg/);
  assert.match(html, /data-trilha-video-embed="https:\/\/www\.youtube-nocookie\.com\/embed\/oqlx-bHd8Ps\?rel=0&amp;modestbranding=1"/);
  assert.match(html, /aria-label="Assistir vídeo comentado: PORTUGUÊS \/ TREINAMENTO COM QUESTÕES/);
  // Vídeo não incorporável vira link seguro 16:9 para abrir fora
  assert.match(html, /<a class="caderno-video-mini" href="https:\/\/exemplo\.org\/aula-comentada"/);
  // Botão de editar link preservado
  assert.match(html, /data-trilha-editar="plano:POR:POR-01" data-link="l-vid"/);
  // CSS do mini player 16:9 (120x68 desktop e 110x62 <=400px) e plataformas compactas (42x34 / 40x34)
  assert.match(cssSrc, /\.caderno \.caderno-video-mini\s*\{[\s\S]*?width:\s*120px;[\s\S]*?height:\s*68px;/);
  assert.match(cssSrc, /@media\s*\(max-width:\s*400px\)\s*\{[\s\S]*?\.caderno \.caderno-video-mini\s*\{[\s\S]*?width:\s*110px;[\s\S]*?height:\s*62px;/);
});

test('Trilha agrupa plataformas (inclusive pendentes) antes da divisória vertical e alinha vídeos à direita', () => {
  const trilhaSrc = fs.readFileSync(path.join(__dirname, '../js/trilha.js'), 'utf8');
  const ctx = {
    window: {},
    document: {},
    URL,
    TrilhaVinculosTRF2: {
      'GOV-03': { nome: 'Gestão de riscos', links: [{ nome: 'Gestão de riscos', url: 'https://questoes.grancursosonline.com.br/questoes?assunto=900', code: 900, exact: true }] },
      'GOV-04': { nome: 'Gestão de projetos', links: [{ nome: 'Gestão de projetos', url: 'https://questoes.grancursosonline.com.br/questoes?assunto=901', code: 901, exact: true }] }
    },
    CadernoQconcursos: { cadernos: { TrilhaVinculosTRF2: {} }, categorias: {} },
    CadernoTEC: { cadernos: { TrilhaVinculosTRF2: {} }, assuntos: {} }
  };
  ctx.window = ctx;
  vm.runInNewContext(trilhaSrc, ctx);

  const state = {
    planoAtivoId: 'p1',
    plano: { id: 'p1', concurso: 'TRF2 - Técnico Judiciário - Área Administrativa' },
    disciplinas: [
      {
        id: 'GOV',
        nome: 'Noções de Governança',
        topicos: [
          { id: 'GOV-03', nome: 'Gestão de riscos' },
          { id: 'GOV-04', nome: 'Gestão de projetos' },
          { id: 'GOV-05', nome: 'Sem vídeo cadastrado' }
        ]
      }
    ],
    links: [
      // Ordem propositalmente embaralhada: vídeo principal cadastrado ANTES do Gran, com Qconcursos e TEC pendentes
      { id: 'v1', tipo: 'trilha', formato: 'video_comentado', principal: true, topicoChave: 'plano:GOV:GOV-03', nome: '"Nova" Lei de Improbidade - Aula 01 (169.1 min) · Estratégia', url: 'https://www.youtube.com/watch?v=uS2Jmzz3v5w' },
      { id: 'g1', tipo: 'trilha', topicoChave: 'plano:GOV:GOV-03', nome: 'Gran', url: 'https://questoes.grancursosonline.com.br/questoes?assunto=900' },
      // Múltiplos vídeos + outra plataforma + TEC antes do Gran
      { id: 'v2a', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'plano:GOV:GOV-04', nome: 'Vídeo A', url: 'https://www.youtube.com/watch?v=4OHPwS6H0hs&t=125' },
      { id: 'tec2', tipo: 'trilha', topicoChave: 'plano:GOV:GOV-04', nome: 'TEC', url: 'https://www.tecconcursos.com.br/questoes/filtrar?formato=OBJETIVA' },
      { id: 'ext2', tipo: 'trilha', topicoChave: 'plano:GOV:GOV-04', nome: 'Caderno extra', url: 'https://exemplo.org/caderno' },
      { id: 'g2', tipo: 'trilha', topicoChave: 'plano:GOV:GOV-04', nome: 'Gran', url: 'https://questoes.grancursosonline.com.br/questoes?assunto=901' },
      { id: 'v2b', tipo: 'trilha', formato: 'video_comentado', topicoChave: 'plano:GOV:GOV-04', nome: 'Vídeo B', url: 'https://www.youtube.com/watch?v=oqlx-bHd8Ps' },
      // Tópico sem vídeo
      { id: 'g3', tipo: 'trilha', topicoChave: 'plano:GOV:GOV-05', nome: 'Gran', url: 'https://questoes.grancursosonline.com.br/questoes?assunto=902' }
    ]
  };

  const html = ctx.Trilha.render(state);
  const topicosHtml = html.split('<article class="trilha-topico"').slice(1);
  assert.equal(topicosHtml.length, 3);

  // Tópico 1 (caso da captura): plataformas (Gran + Qconcursos pendente + TEC pendente) ANTES da divisória e vídeo DEPOIS
  const t1 = topicosHtml[0];
  const idxPlat1 = t1.indexOf('caderno-acessos-plataformas');
  const idxGran1 = t1.indexOf('gran-link');
  const idxPendQc1 = t1.indexOf('Qconcursos: filtro deste subtópico ainda não verificado');
  const idxPendTec1 = t1.indexOf('TEC Concursos: filtro deste subtópico ainda não verificado');
  const idxDiv1 = t1.indexOf('caderno-acessos-divisoria');
  const idxVid1 = t1.indexOf('caderno-acessos-videos');
  assert.ok(idxPlat1 > 0 && idxGran1 > idxPlat1 && idxPendQc1 > idxGran1 && idxPendTec1 > idxPendQc1);
  assert.ok(idxDiv1 > idxPendTec1 && idxVid1 > idxDiv1);

  // Tópico 2: ordem Gran -> Qconcursos pendente -> TEC -> extra | divisória | 2 vídeos
  const t2 = topicosHtml[1];
  assert.ok(t2.indexOf('gran-link') < t2.indexOf('Qconcursos: filtro'));
  assert.ok(t2.indexOf('Qconcursos: filtro') < t2.indexOf('tec-link'));
  assert.ok(t2.indexOf('tec-link') < t2.indexOf('https://exemplo.org/caderno'));
  assert.ok(t2.indexOf('https://exemplo.org/caderno') < t2.indexOf('caderno-acessos-divisoria'));
  assert.ok(t2.indexOf('caderno-acessos-divisoria') < t2.indexOf('caderno-acessos-videos'));
  assert.equal((t2.match(/class="caderno-video-mini"/g) || []).length, 2);

  // Tópico 3: sem vídeo -> sem divisória vertical solta
  const t3 = topicosHtml[2];
  assert.doesNotMatch(t3, /caderno-acessos-divisoria/);
  assert.doesNotMatch(t3, /caderno-acessos-videos/);
});

test('infoVideo formata horários padrão YouTube, distingue duração decimal de ponto de início e preserva start= no embed', () => {
  const trilhaSrc = fs.readFileSync(path.join(__dirname, '../js/trilha.js'), 'utf8');
  const ctx = { window: {}, document: {}, URL };
  ctx.window = ctx;
  vm.runInNewContext(trilhaSrc, ctx);

  // Duração decimal no título (169.1 min) -> Duração 2:49:06, SEM virar start= no embed
  const d1 = ctx.Trilha.infoVideo('https://www.youtube.com/watch?v=uS2Jmzz3v5w', '"Nova" Lei de Improbidade - Prof. Herbert Almeida - Aula 01 (169.1 min) · Estratégia Concursos');
  assert.equal(d1.duracaoTexto, '2:49:06');
  assert.equal(d1.inicioSegundos, 0);
  assert.equal(d1.inicioTexto, '');
  assert.doesNotMatch(d1.embedUrl, /[?&]start=/);
  assert.equal(d1.tituloLimpo, '"Nova" Lei de Improbidade - Prof. Herbert Almeida - Aula 01 · Estratégia Concursos');

  // Duração decimal composta (Décio Terror, 212.8 min) -> 3:32:48 preservando o autor
  const d2 = ctx.Trilha.infoVideo('https://www.youtube.com/watch?v=WxlqsT8s0_8', 'PORTUGUÊS / TREINAMENTO COM QUESTÕES (Décio Terror, 212.8 min) · Décio Terror');
  assert.equal(d2.duracaoTexto, '3:32:48');
  assert.equal(d2.inicioSegundos, 0);
  assert.equal(d2.tituloLimpo, 'PORTUGUÊS / TREINAMENTO COM QUESTÕES (Décio Terror) · Décio Terror');

  // Parâmetro real na URL (t=125, t=1h2m5s, start=90) -> Começar em m:ss / h:mm:ss e preserva &start= no embed
  const s1 = ctx.Trilha.infoVideo('https://www.youtube.com/watch?v=4OHPwS6H0hs&t=125', 'Lei 8.112 - Questões');
  assert.equal(s1.inicioSegundos, 125);
  assert.equal(s1.inicioTexto, '2:05');
  assert.match(s1.embedUrl, /&start=125$/);

  const s2 = ctx.Trilha.infoVideo('https://youtu.be/4OHPwS6H0hs?t=1h2m5s', 'Aula longa (169.1 min)');
  assert.equal(s2.inicioSegundos, 3725);
  assert.equal(s2.inicioTexto, '1:02:05');
  assert.equal(s2.duracaoTexto, '2:49:06');
  assert.match(s2.embedUrl, /&start=3725$/);
});

test('Modal Resolver questões renderiza player 16:9 sob demanda com link original, edição e limpeza ao fechar', () => {
  const qiaSrc = fs.readFileSync(path.join(__dirname, '../js/questoes-ia-ui.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '../css/styles.css'), 'utf8');

  assert.match(qiaSrc, /class="mat-q-video-card" data-mat-q-video-card/);
  assert.match(qiaSrc, /data-mat-q-play-embed="/);
  assert.match(qiaSrc, /class="mat-q-video-frame"/);
  assert.match(qiaSrc, /mat-q-video-origem is-youtube" href="' \+ esc\(href\) \+ '" target="_blank" rel="noopener noreferrer" aria-label="Abrir no YouTube"/);
  assert.match(qiaSrc, /<svg aria-hidden="true"[^>]*>[\s\S]*?<\/svg><span>YouTube<\/span>/);
  assert.match(qiaSrc, /Abrir original ↗/);
  assert.match(qiaSrc, /data-mat-q-edit-link="/);
  assert.match(qiaSrc, /modalQuestoes\.addEventListener\('close',[\s\S]*?iframe\.mat-q-video-frame/);
  assert.match(cssSrc, /\.mat-q-video-stage\s*\{[\s\S]*?aspect-ratio:\s*16\s*\/\s*9;/);
  assert.match(cssSrc, /\.caderno \.caderno-acessos-divisoria\s*\{/);
});


test('Modal de vídeo direto usa estilo estudo-dialogo e botão de fechar circular com ícone SVG', () => {
  const qiaSrc = fs.readFileSync(path.join(__dirname, '../js/questoes-ia-ui.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '../css/styles.css'), 'utf8');

  assert.match(qiaSrc, /modalVideoDireto\.className\s*=\s*'estudo-dialogo mat-video-direto-modal'/);
  assert.match(qiaSrc, /class="mat-modal-x" data-mat-vd-fechar aria-label="Fechar vídeo" title="Fechar"><svg viewBox="0 0 16 16"/);
  assert.match(cssSrc, /\.mat-video-direto-modal \.mat-modal-head\s*\{[\s\S]*?display:\s*flex;/);
  assert.match(cssSrc, /\.mat-video-direto-modal \.mat-modal-x\s*\{[\s\S]*?border-radius:\s*999px;[\s\S]*?background:\s*transparent;/);
});

test('Login com Google solicita escopo drive.file e notifica interface ao conectar sessão do Drive', () => {
  const fbSrc = fs.readFileSync(path.join(__dirname, '../js/firebase-sync.js'), 'utf8');
  const qiaSrc = fs.readFileSync(path.join(__dirname, '../js/questoes-ia-ui.js'), 'utf8');
  assert.match(fbSrc, /const provider = new GoogleAuthProvider\(\);\s*provider\.addScope\('https:\/\/www\.googleapis\.com\/auth\/drive\.file'\);/);
  assert.match(fbSrc, /async function conectarDrivePosLogin\(uid, token\)/);
  assert.match(fbSrc, /conectarDrivePosLogin\(uid, token\);/);
  assert.match(qiaSrc, /addEventListener\('gabaritei-drive-change'/);

  const dados = new Map();
  const eventos = [];
  const storage = { getItem: k => dados.get(k) || null, setItem: (k, v) => dados.set(k, v), removeItem: k => dados.delete(k) };
  const source = fs.readFileSync(path.join(__dirname, '../js/materiais-drive.js'), 'utf8');
  const ctx = {
    sessionStorage: storage,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    dispatchEvent: ev => eventos.push(ev),
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(source, ctx);
  const M2 = ctx.GabariteiMateriais;
  M2.identificarUsuarioDrive('u-1');
  M2.definirSessaoDrive('tok-1', 'pasta-1');
  M2.identificarUsuarioDrive('u-1');
  assert.equal(M2.driveConectado(), true);
  assert.equal(M2.obterSessaoDrive().token, 'tok-1');
  assert.ok(eventos.some(e => e.type === 'gabaritei-drive-change' && e.detail.conectado === true && e.detail.uid === 'u-1'));
  M2.identificarUsuarioDrive('u-2');
  assert.equal(M2.driveConectado(), false);
  assert.ok(eventos.some(e => e.type === 'gabaritei-drive-change' && e.detail.conectado === false && e.detail.uid === 'u-2'));
});

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function load() {
  const c = vm.createContext({ window: {}, URL });
  for (const f of [
    'data/edital-iff-analista-2026.js',
    'data/edital-iff-tecnico-2026.js',
    'data/caderno-iff-analista.js',
    'data/caderno-iff-tecnico.js',
    'data/caderno-qconcursos.js',
    'data/caderno-tec.js',
    'js/trilha.js'
  ]) {
    vm.runInContext(fs.readFileSync(f, 'utf8'), c);
  }
  return c.window;
}

test('IFF Analista em Educação (Cargo 402) respeita identidade, Anexo III e não contamina outros cargos', () => {
  const w = load();
  const b = w.EditalIFFAnalista2026.base;
  const tec = w.EditalIFFTecnico2026.base;
  assert.equal(b.id, 'edital-iff-analista-gestao-publica-2026');
  assert.notEqual(b.id, tec.id);
  assert.equal(b.banca, 'Instituto AOCP');
  assert.equal(b.nivel, 'superior');
  assert.equal(b.salario, 'R$ 5.215,39');
  assert.equal(b.janelaProva.inicio, '2027-04-04');
  assert.equal(b.notaCorteVerificada, false);
  assert.equal(b.incidenciaVerificada, false);
  assert.equal(b.notaCorte, '');
  assert.equal(b.disciplinas.length, 6);
  assert.equal(b.disciplinas.reduce((s, d) => s + d.peso, 0), 60);
  const ts = b.disciplinas.flatMap(d => d.topicos);
  assert.equal(ts.length, 71);
  assert.equal(new Set(ts.map(t => t.id)).size, ts.length);
  assert(ts.every(t => Number.isFinite(t.horas_estimadas) && t.horas_estimadas > 0 && t.horas_estimadas <= 9));
  assert(fs.existsSync(b.foto));
  assert.equal(w.EditalIFFAnalista2026.atualizarCatalogo({ id: b.id }).foto, b.foto);
  assert.equal(w.EditalIFFAnalista2026.atualizarCatalogo({ id: b.id, foto: 'pessoal.png' }).foto, 'pessoal.png');
  assert.equal(w.CATALOGO_EDITAIS_BASE.filter(e => e.id === b.id).length, 1);

  // Conteúdos essenciais do Cargo 402 (Anexo III)
  assert(b.disciplinas.find(d => d.id === 'LEG').topicos.some(t => t.nome.includes('11.091')));
  assert(b.disciplinas.find(d => d.id === 'LEG').topicos.some(t => t.nome.includes('11.892')));
  assert(b.disciplinas.find(d => d.id === 'LEG').topicos.some(t => t.nome.includes('10.861')));
  assert(b.disciplinas.find(d => d.id === 'APU').topicos.some(t => t.nome.includes('13.243')));
  assert(b.disciplinas.find(d => d.id === 'APU').topicos.some(t => t.nome.includes('01/2016')));
  assert(b.disciplinas.find(d => d.id === 'AFO').topicos.some(t => t.nome.includes('4.320')));
  assert(b.disciplinas.find(d => d.id === 'AFO').topicos.some(t => t.nome.includes('101/2000')));
  assert(b.disciplinas.find(d => d.id === 'DAD').topicos.some(t => t.nome.includes('10.024')));
});

test('IFF Técnico em Educação (Cargo 305) respeita identidade, Anexo III e compatibilidade de Conhecimentos Gerais', () => {
  const w = load();
  const a = w.EditalIFFAnalista2026.base;
  const t = w.EditalIFFTecnico2026.base;
  assert.equal(t.id, 'edital-iff-tecnico-administrativa-2026');
  assert.equal(t.banca, 'Instituto AOCP');
  assert.equal(t.nivel, 'medio');
  assert.equal(t.salario, 'R$ 3.181,39');
  assert.equal(t.janelaProva.inicio, '2027-04-04');
  assert.equal(t.notaCorteVerificada, false);
  assert.equal(t.incidenciaVerificada, false);
  assert.equal(t.disciplinas.length, 6);
  assert.equal(t.disciplinas.reduce((s, d) => s + d.peso, 0), 60);
  const ts = t.disciplinas.flatMap(d => d.topicos);
  assert.equal(ts.length, 55);
  assert.equal(new Set(ts.map(x => x.id)).size, ts.length);
  assert(ts.every(x => Number.isFinite(x.horas_estimadas) && x.horas_estimadas > 0 && x.horas_estimadas <= 9));

  // Conhecimentos Gerais idênticos para conciliação de planos Manhã + Tarde
  assert.deepEqual(
    t.disciplinas.find(d => d.id === 'POR').topicos.map(x => x.nome),
    a.disciplinas.find(d => d.id === 'POR').topicos.map(x => x.nome)
  );
  assert.deepEqual(
    t.disciplinas.find(d => d.id === 'LEG').topicos.map(x => x.nome),
    a.disciplinas.find(d => d.id === 'LEG').topicos.map(x => x.nome)
  );
  // Conteúdos essenciais exclusivos do Cargo 305
  assert(t.disciplinas.find(d => d.id === 'MAT').topicos.some(x => x.nome.toLowerCase().includes('estoques')));
  assert(t.disciplinas.find(d => d.id === 'GDP').topicos.some(x => x.nome.toLowerCase().includes('arquivamento')));
  assert(t.disciplinas.find(d => d.id === 'ORC').topicos.some(x => x.nome.toLowerCase().includes('empenho')));
});

test('cadernos IFF Analista e Técnico usam Instituto AOCP (982), nível correto, precisão de recortes e isolamento', () => {
  const w = load();
  const cases = [
    {
      base: w.EditalIFFAnalista2026.base,
      map: w.TrilhaVinculosIFFAnalista,
      auditPath: 'data/caderno-iff-analista-gran-auditoria.json',
      nivel: '1',
      count: 71
    },
    {
      base: w.EditalIFFTecnico2026.base,
      map: w.TrilhaVinculosIFFTecnico,
      auditPath: 'data/caderno-iff-tecnico-gran-auditoria.json',
      nivel: '2',
      count: 55
    }
  ];

  for (const cfg of cases) {
    const audit = JSON.parse(fs.readFileSync(cfg.auditPath, 'utf8'));
    const ts = cfg.base.disciplinas.flatMap(d => d.topicos);
    assert.equal(Object.keys(cfg.map).length, cfg.count);
    assert.equal(audit.vinculos.length, cfg.count);

    for (const t of ts) {
      const v = cfg.map[t.id];
      assert(v, t.id);
      assert.equal(v.nome, t.nome);
      assert.equal(v.links.length, 1);
      const l = v.links[0];
      const u = new URL(l.url);
      assert.equal(u.hostname, 'questoes.grancursosonline.com.br');
      assert.equal(u.searchParams.get('banca'), '982');
      assert.equal(u.searchParams.get('nivel'), cfg.nivel);
      assert.equal(u.searchParams.get('anulada'), '0');
      assert.equal(u.searchParams.get('desatualizada'), '0');
      assert.equal(u.searchParams.get('assunto'), l.code);
      assert(l.verificadoEm);
      assert.equal(l.assuntosVerificados.map(x => x.id).join(','), l.code);
      assert(l.assuntosVerificados.every(x => x.nome && x.questoesCatalogo > 0));
      if (l.filtroAmplo || l.coberturaParcial) assert(l.aviso);
    }

    // Não-regressão: recortes específicos de leis nunca devem voltar para lei inteira ou disciplina inteira
    assert.equal(cfg.map['LEG-04'].links[0].code, '404502');
    assert.equal(cfg.map['LEG-10'].links[0].code, '430196,430197');
    assert(!cfg.map['LEG-10'].links[0].code.split(',').includes('405602'));
    assert(!cfg.map['LEG-14'].links[0].code.split(',').includes('429796'));
    assert.equal(cfg.map['POR-13'].links[0].code, '409455');
    assert.equal(cfg.map['POR-14'].links[0].code, '409479');

    const html = w.Trilha.render({
      plano: { concurso: cfg.base.titulo, origemEditalId: cfg.base.id },
      disciplinas: cfg.base.disciplinas,
      links: []
    });
    assert.equal((html.match(/class="trilha-topico"/g) || []).length, cfg.count);
    assert(html.includes('>Instituto AOCP<'));
    assert(!html.includes('Caderno de questões indisponível'));
  }

  // Isolamento: outros cargos do IFF ou IFRJ não herdam caderno errado
  for (const titulo of [
    'IFF RJ — Analista em Educação · Pedagogia (Edital 2026)',
    'IFF RJ — Técnico em Educação · Física (Edital 2026)',
    'IFRJ — Assistente em Administração (base: Edital 2022)'
  ]) {
    const html = w.Trilha.render({
      plano: { concurso: titulo },
      disciplinas: w.EditalIFFAnalista2026.base.disciplinas,
      links: []
    });
    assert(html.includes('Caderno de questões indisponível'), titulo);
  }
});

(function (g) {
  'use strict';
  const M = g.GabariteiMateriais;
  const esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const btn = (a, t) =>
    '<button type="button" class="botao-mini botao-secundario" data-bib="' + a + '">' + esc(t) + '</button>';
  const norm = (t) =>
    String(t || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const agora = () => new Date().toISOString();
  const mb = (n) => (n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  let ctx;
  function dialogo(titulo, html) {
    const d = document.createElement('dialog');
    d.className = 'bib-modal';
    d.innerHTML =
      '<header><h2>' +
      esc(titulo) +
      '</h2>' +
      btn('sair', 'Fechar') +
      '</header>' +
      html +
      '<p role="status"></p>';
    document.body.append(d);
    d.querySelector('[data-bib=sair]').onclick = () => d.close();
    d.onclose = () => d.remove();
    d.showModal();
    return d;
  }
  function acoes(el, fn) {
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-bib]');
      if (!b || b.disabled || b.dataset.bib === 'sair') return;
      b.disabled = true;
      try {
        await fn(b.dataset.bib, b);
      } catch (err) {
        const status = el.querySelector('[role=status]');
        if (status) status.textContent = err.message;
        else ctx.toast(err.message, 'erro');
      } finally {
        b.disabled = false;
      }
    });
  }
  function persistir() {
    if (!ctx.salvar()) throw Error('Sem espaço para salvar. Exporte um backup.');
  }
  function ativos() {
    return (ctx.state.materiais || []).filter((m) => m && !m.excluidoEm);
  }
  function vinculo(m) {
    return m.vinculos?.find((v) => v.planoId === ctx.state.planoAtivoId);
  }
  function abrir(m, pagina, vinculoExato) {
    if (!m) throw Error('Material indisponível. Confira a lixeira.');
    if (m.url) {
      if (/^https:\/\//i.test(m.url)) g.open(m.url, '_blank', 'noopener,noreferrer');
      return;
    }
    return g.GabariteiPdfReader.abrir({
      material: m,
      vinculo: vinculoExato || vinculo(m),
      pagina,
      autorizarDrive: ctx.autorizarDrive,
      onSalvarEstado: persistir,
      onNotificar: ctx.toast,
      onEnviarNotebook: (file) => notebook([m], [file]),
    });
  }
  function notebook(materiais, arquivos) {
    const root = document.querySelector('#questoes-ia');
    if (!root) {
      location.hash = 'cadernos';
      g.addEventListener(
        'hashchange',
        () =>
          setTimeout(() => {
            if (document.querySelector('#questoes-ia')) notebook(materiais, arquivos);
          }, 0),
        { once: true },
      );
      return;
    }
    const disc = vinculo(materiais[0])?.disciplinaId;
    const destino = ctx.state.config.cadernosDisciplina?.[disc];
    root.dispatchEvent(new CustomEvent('biblioteca-notebook', { detail: { materiais, arquivos, destino } }));
  }
  async function drive() {
    if (!M.driveConectado()) {
      const token = await ctx.autorizarDrive();
      const pasta = await M.criarClienteDrive(token).garantirPasta();
      M.definirSessaoDrive(token, pasta);
    }
    const { token, pastaId } = M.obterSessaoDrive();
    return { cliente: M.criarClienteDrive(token), pastaId };
  }
  async function original(m) {
    let bytes = await M.lerPdfLocal(m.id, { base: true });
    if (!bytes && m.driveFileId) {
      const { cliente } = await drive();
      bytes = await cliente.baixarPdf(m.driveOriginalId || m.driveFileId);
      if (m.hash && m.hash !== (await M.assinaturaPdf(bytes)))
        throw Error('O original mudou no Drive. Importe como nova versão.');
      await M.salvarPdfLocal(m.id, bytes, { comoBase: true });
    }
    if (!bytes) throw Error('Original indisponível neste navegador.');
    return bytes;
  }
  async function enviar(m, copia = false) {
    await drive();
    const base = await original(m);
    if (copia) {
      const novo = {
        ...m,
        id: M.novoId('mat'),
        nome: 'Cópia · ' + m.nome,
        driveOriginalId: '',
        driveFileId: '',
        driveModifiedTime: '',
        vinculos: structuredClone(m.vinculos),
        marcacoes: structuredClone(m.marcacoes),
      };
      await M.salvarPdfLocal(novo.id, base, { comoBase: true });
      ctx.state.materiais.unshift(novo);
      m = novo;
      persistir();
    }
    if (!(await M.pendencia(m))) {
      if (m.driveFileId && m.driveOriginalId === m.driveFileId && !m.marcacoes?.length) return;
      const editado = m.marcacoes?.length || !!m.driveFileId;
      if (editado)
        await M.salvarPdfLocal(
          m.id,
          await M.aplicarMarcacoesNoPdf(base, m.marcacoes || [], await g.GabariteiPdfReader.carregarPdfLib()),
        );
      await M.marcarPendente(m, editado ? 'edicao' : 'original');
    }
    await M.sincronizarMaterial(m, persistir);
  }
  async function backup(status) {
    const { cliente, pastaId } = await drive();
    for (const m of ctx.state.materiais || []) {
      if (m.url) continue;
      status.textContent = 'Conferindo ' + m.nome;
      if (!m.driveFileId || (await M.pendencia(m))) await enviar(m);
      if (!m.driveFileId || (await M.pendencia(m))) throw Error('Backup incompleto. Confira ' + m.nome);
    }
    const dados = { ...ctx.state };
    for (const k of ['plano', 'disciplinas', 'cronogramas', 'links']) delete dados[k];
    const bytes = new TextEncoder().encode(JSON.stringify(dados));
    await cliente.enviarNovoPdf(
      bytes,
      'Gabaritei-' + agora().replace(/:/g, '-') + '.json',
      pastaId,
      'application/json',
    );
    status.textContent = 'Backup do estudo salvo no Drive junto dos PDFs.';
  }
  async function biblioteca(lixeira = false) {
    const d = dialogo(
      'Biblioteca geral',
      '<div class="bib-bar"><input type="search" placeholder="Buscar PDF, origem ou assunto" aria-label="Buscar material">' +
        btn('fav', '★ Favoritos') +
        btn('link', 'Adicionar link') +
        btn('lixo', 'Lixeira') +
        btn('backup', 'Backup no Drive') +
        '</div><p data-espaco></p><details><summary>NotebookLM · enviar selecionados</summary><div class="bib-bar">' +
        btn('originais', 'Originais') +
        btn('anotados', 'Com marcações') +
        '</div><label>Comando para copiar<select data-prompt><option>Resuma cada capítulo em tópicos e cite as páginas de origem.</option><option>Monte um simulado com 10 questões e gabarito comentado no final.</option><option>Crie um mapa mental hierárquico com conceitos e exceções.</option></select></label>' +
        btn('copiar', 'Copiar comando') +
        '</details><div data-lista></div>',
    );
    const lista = d.querySelector('[data-lista]'),
      busca = d.querySelector('input'),
      status = d.querySelector('[role=status]');
    let favoritos = false,
      geracao = 0;
    const selecionados = new Set();
    async function pintar() {
      const seq = ++geracao;
      const itens = (ctx.state.materiais || []).filter(
        (m) =>
          m &&
          !!m.excluidoEm === lixeira &&
          (!favoritos || m.favorito) &&
          norm(
            [
              m.nome,
              m.origem,
              ...(m.vinculos || []).map((v) => ctx.D.topicoPorId(ctx.state, v.topicoId)?.nome),
            ].join(' '),
          ).includes(norm(busca.value)),
      );
      d.querySelector('[data-bib=lixo]').textContent = lixeira ? 'Voltar aos materiais' : 'Lixeira';
      lista.innerHTML =
        itens
          .map(
            (m) =>
              '<article data-id="' +
              esc(m.id) +
              '"><div class="bib-bar">' +
              (m.url || lixeira
                ? ''
                : '<input type="checkbox" aria-label="Selecionar ' +
                  esc(m.nome) +
                  '" ' +
                  (selecionados.has(m.id) ? 'checked' : '') +
                  '>') +
              '<strong>' +
              esc(m.nome) +
              '</strong><small>' +
              esc(m.origem || '') +
              '</small></div><small data-status></small><div class="bib-bar">' +
              (lixeira
                ? btn('recuperar', 'Restaurar')
                : btn('abrir', 'Abrir') +
                  btn('estrela', m.favorito ? '★' : '☆') +
                  btn('origem', 'Origem') +
                  (m.url
                    ? ''
                    : btn('versao', 'Nova versão') +
                      btn('offline', 'Baixar offline') +
                      btn('limpar', 'Limpar cópia local') +
                      btn('sync', 'Sincronizar') +
                      btn('copia', 'Salvar cópia no Drive')) +
                  btn('remover', 'Mover à lixeira')) +
              '</div></article>',
          )
          .join('') || '<p>Nenhum material encontrado.</p>';
      let total = 0;
      for (const [i, el] of [...lista.children].entries()) {
        const m = itens[i];
        if (!m) break;
        if (m.url) continue;
        const info = await M.resumoLocal(m);
        if (seq !== geracao) return;
        total += info.tamanho;
        el.querySelector('[data-status]').textContent = [
          m.versaoDe ? 'Nova versão' : 'PDF',
          M.progressoLeitura(vinculo(m)?.leitura || m).pct + '%',
          info.pendente ? 'Envio pendente' : m.driveFileId ? 'No Drive' : 'Só local',
          info.disponivel ? 'Offline · ' + mb(info.tamanho) : 'Sem cópia local',
        ].join(' · ');
        const limpar = el.querySelector('[data-bib=limpar]');
        if (limpar) limpar.disabled = info.pendente || !m.driveFileId || !info.disponivel;
      }
      d.querySelector('[data-espaco]').textContent =
        itens.length + ' materiais · ' + mb(total) + ' neste navegador · ' + selecionados.size + ' selecionados';
    }
    lista.onchange = (e) => {
      const id = e.target.closest('article').dataset.id;
      e.target.checked ? selecionados.add(id) : selecionados.delete(id);
      pintar();
    };
    busca.oninput = pintar;
    acoes(d, async (a, b) => {
      const m = ctx.state.materiais.find((m) => m.id === b.closest('article')?.dataset.id);
      status.textContent = '';
      if (a === 'lixo') {
        lixeira = !lixeira;
        selecionados.clear();
      }
      if (a === 'fav') {
        favoritos = !favoritos;
        b.setAttribute('aria-pressed', favoritos);
      }
      if (a === 'abrir') {
        d.dataset.envio = '1';
        d.close();
        return abrir(m);
      }
      if (a === 'link') {
        const url = prompt('Endereço HTTPS da aula, legislação ou documento');
        if (!url) return;
        if (new URL(url).protocol !== 'https:') throw Error('Use um endereço HTTPS.');
        const nome = prompt('Nome do material');
        if (!nome) return;
        ctx.state.materiais.unshift({ ...M.criarMaterial({ nome }), url });
        lixeira = false;
      }
      if (a === 'origem') {
        const valor = prompt('Curso, professor, ano e aula', m.origem || '');
        if (valor !== null) m.origem = valor.trim().slice(0, 250);
      }
      if (a === 'estrela') m.favorito = !m.favorito;
      if (a === 'remover') {
        m.excluidoEm = agora();
        selecionados.delete(m.id);
      }
      if (a === 'recuperar') delete m.excluidoEm;
      if (a === 'offline') {
        await original(m);
        status.textContent = 'PDF disponível offline.';
      }
      if (a === 'limpar') {
        if (!m.driveFileId || (await M.pendencia(m))) throw Error('Sincronize antes de limpar.');
        const { cliente } = await drive();
        const remoto = await cliente.baixarPdf(m.driveOriginalId || m.driveFileId);
        if ((await M.assinaturaPdf(remoto)) !== (await M.assinaturaPdf(await original(m))))
          throw Error('Original diferente. Cópia local preservada.');
        if (await M.pendencia(m)) throw Error('Envio pendente.');
        await M.removerPdfLocal(m.id);
      }
      if (a === 'sync' || a === 'copia') {
        if (a === 'copia' && !confirm('Manter o arquivo atual e enviar uma cópia separada para o Drive?')) return;
        await enviar(m, a === 'copia');
        status.textContent = 'Operação concluída.';
      }
      if (a === 'backup') await backup(status);
      if (a === 'copiar') {
        await navigator.clipboard.writeText(d.querySelector('[data-prompt]').value);
        status.textContent = 'Comando copiado.';
      }
      if (a === 'versao') {
        const f = document.createElement('input');
        f.type = 'file';
        f.accept = '.pdf';
        f.onchange = async () => {
          try {
            if (!f.files.length) return;
            const file = f.files[0],
              bytes = new Uint8Array(await file.arrayBuffer());
            const hash = await M.assinaturaPdf(bytes);
            if (ativos().some((x) => x.hash === hash)) throw Error('Esta versão já existe.');
            const lib = await g.GabariteiPdfReader.carregarPdfLib();
            const doc = await lib.PDFDocument.load(bytes);
            const novo = M.criarMaterial({
              nome: file.name,
              totalPaginas: doc.getPageCount(),
              tamanhoBytes: file.size,
            });
            Object.assign(novo, {
              hash,
              versaoDe: m.id,
              origem: m.origem,
              vinculos: m.vinculos.map(({ planoId, disciplinaId, topicoId }) => ({
                planoId,
                disciplinaId,
                topicoId,
              })),
            });
            await M.salvarPdfLocal(novo.id, bytes, { comoBase: true });
            ctx.state.materiais.unshift(novo);
            persistir();
            await pintar();
          } catch (e) {
            status.textContent = e.message;
          }
        };
        f.click();
        return;
      }
      if (a === 'originais' || a === 'anotados') {
        const mats = ativos().filter((x) => selecionados.has(x.id)),
          files = [];
        if (!mats.length) throw Error('Selecione ao menos um PDF.');
        for (const mat of mats) {
          let bytes = await original(mat);
          if (a === 'anotados')
            bytes = await M.aplicarMarcacoesNoPdf(
              bytes,
              mat.marcacoes || [],
              await g.GabariteiPdfReader.carregarPdfLib(),
            );
          files.push(new File([bytes], mat.nome.replace(/\.pdf$/i, '') + '.pdf', { type: 'application/pdf' }));
        }
        d.dataset.envio = '1';
        d.close();
        notebook(mats, files);
        return;
      }
      if (m) m.atualizadoEm = agora();
      persistir();
      await pintar();
    });
    d.addEventListener(
      'close',
      () => {
        if (!d.dataset.envio && ctx.rota === 'cadernos') ctx.render();
      },
      { once: true },
    );
    await pintar();
  }

  function leitor({
    overlay,
    doc,
    material: m,
    st,
    irParaPagina,
    renderizarPagina,
    fecharComConfirmacao,
    opcoes,
    bytes,
  }) {
    const barra = document.createElement('div');
    barra.className = 'bib-bar bib-tools';
    barra.innerHTML =
      btn('buscar', 'Buscar') +
      btn('indice', 'Índice e miniaturas') +
      btn('marcador', '☆ Página') +
      btn('foco', 'Foco') +
      btn('resumo', 'Destaques') +
      btn('original', 'Original') +
      btn('timer', '▶ Iniciar') +
      btn('fim', 'Finalizar estudo');
    overlay.querySelector('.pdf-rd-toolbar').after(barra);
    const timer = barra.querySelector('[data-bib=timer]');
    const paginas = new Set();
    let inicio = 0,
      tempo = 0;
    const decorrido = () => tempo + (inicio ? Date.now() - inicio : 0);
    const atualizar = () => {
      const t = Math.floor(decorrido() / 1000);
      timer.textContent =
        (inicio ? 'Ⅱ ' : '▶ ') + (t ? Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') : 'Iniciar');
    };
    const interval = setInterval(atualizar, 1000);
    const v = opcoes.vinculo || vinculo(m);
    function salvar() {
      opcoes.onSalvarEstado?.();
    }
    function download(data, nome, tipo) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: tipo }));
      a.download = nome;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    function ir(d, n) {
      d.close();
      irParaPagina(n);
    }
    function resumo() {
      const notas = m.marcacoes.filter((n) => n.texto || n.nota).sort((a, b) => a.pagina - b.pagina);
      const d = dialogo(
        'Destaques e notas',
        btn('exportar', 'Exportar resumo') +
          notas
            .map(
              (n, i) =>
                '<article data-n="' +
                i +
                '"><small>Pág. ' +
                n.pagina +
                '</small><p>' +
                esc(n.texto || n.nota) +
                '</p><div class="bib-bar">' +
                btn('ir', 'Abrir página') +
                btn('card', 'Criar flashcard') +
                btn('questao', 'Criar questão') +
                '</div></article>',
            )
            .join('') +
          (notas.length ? '' : '<p>Marque um trecho ou adicione uma nota.</p>'),
      );
      acoes(d, (a, b) => {
        if (a === 'exportar')
          return download(
            m.nome + '\n\n' + notas.map((n) => 'Página ' + n.pagina + '\n' + (n.texto || n.nota)).join('\n\n'),
            'Resumo.txt',
            'text/plain;charset=utf-8',
          );
        const n = notas[b.closest('article').dataset.n];
        if (a === 'ir') return ir(d, n.pagina);
        const verso = n.texto || n.nota;
        const frente = prompt(a === 'card' ? 'Pergunta do cartão' : 'Enunciado da questão');
        if (!frente?.trim()) return;
        const { state, D } = ctx;
        if (a === 'card') {
          let deck = state.flashcards.find((x) => x.materialId === m.id && x.planoId === state.planoAtivoId);
          if (!deck) {
            deck = {
              id: M.novoId('fcd'),
              planoId: state.planoAtivoId,
              materialId: m.id,
              disciplinaId: v?.disciplinaId || null,
              nome: m.nome,
              criadoEm: D.hojeISO(),
              cards: [],
            };
            state.flashcards.push(deck);
          }
          deck.cards.push({
            id: M.novoId('fck'),
            frente,
            verso,
            criadoEm: D.hojeISO(),
            pagina: n.pagina,
            sr: {
              intervalo: 0,
              facilidade: 2.5,
              repeticoes: 0,
              lapsos: 0,
              proximaRevisao: null,
              ultimaRevisao: null,
            },
          });
        } else {
          const alternativa = prompt('Digite uma alternativa incorreta. O destaque será a resposta correta.');
          if (!alternativa || alternativa === verso) return;
          const correta = Math.random() < 0.5 ? 0 : 1;
          registrarQuestao(
            { id: M.novoId('manual'), nome: m.nome },
            {
              id: M.novoId('questao'),
              enunciado: frente,
              alternativas: correta ? [alternativa, verso] : [verso, alternativa],
              correta,
            },
            { materialId: m.id, pagina: n.pagina, manual: true },
          );
        }
        persistir();
        d.querySelector('[role=status]').textContent =
          a === 'card' ? 'Cartão salvo em Revisões.' : 'Questão salva em Estatísticas e erros.';
      });
    }
    acoes(barra, async (a, b) => {
      if (a === 'timer') {
        if (inicio) {
          tempo = decorrido();
          inicio = 0;
        } else {
          inicio = Date.now();
          paginas.add(st.pagina);
        }
        atualizar();
      }
      if (a === 'fim') {
        if (!v || v.planoId !== ctx.state.planoAtivoId || !ctx.D.topicoPorId(ctx.state, v.topicoId))
          throw Error('Abra o PDF pelo tópico do plano ativo para registrar.');
        if (!decorrido()) throw Error('Inicie o cronômetro de estudo.');
        const duracaoMin = Math.max(1, Math.round(decorrido() / 60000));
        if (!confirm('Registrar ' + duracaoMin + ' min e ' + paginas.size + ' página(s) no plano ativo?')) return;
        tempo = decorrido();
        inicio = 0;
        await fecharComConfirmacao(true);
        if (overlay.isConnected) return;
        const p = [...paginas].sort((a, b) => a - b);
        const materialEstudo = {
          nome: m.nome,
          totalPaginas: doc.numPages,
          trecho: ('Páginas ' + p.join(', ')).slice(0, 160),
        };
        if (p.at(-1) - p[0] + 1 === p.length)
          Object.assign(materialEstudo, { paginaInicial: p[0], paginaFinal: p.at(-1) });
        ctx.concluirRegistro({
          tipo: 'teoria',
          topicoId: v.topicoId,
          duracaoMin,
          qFeitas: 0,
          qCertas: 0,
          materialEstudo,
          leituraPdf: { id: m.id, paginas: p },
          obs: materialEstudo.trecho,
        });
      }
      if (a === 'foco') {
        b.textContent = overlay.classList.toggle('bib-foco') ? 'Sair do foco' : 'Foco';
        renderizarPagina();
      }
      if (a === 'resumo') resumo();
      if (a === 'original') {
        const d = dialogo(
          'Original preservado',
          btn('baixar', 'Baixar sem marcações') +
            btn('restaurar', 'Restaurar original') +
            (m.historicoNotas?.length ? btn('historico', 'Recuperar marcações anteriores') : ''),
        );
        acoes(d, (acao) => {
          if (acao === 'baixar') return download(bytes, 'Original-' + m.nome, 'application/pdf');
          if (acao === 'historico') {
            const anterior = m.historicoNotas.pop();
            m.historicoNotas.push({ data: agora(), marcacoes: m.marcacoes });
            m.restauradoEm = agora();
            m.marcacoes = anterior.marcacoes;
            st.sujo = true;
            salvar();
            d.close();
            renderizarPagina();
            return;
          }
          if (!confirm('Arquivar as marcações atuais e restaurar o original?')) return;
          (m.historicoNotas ||= []).push({ data: agora(), marcacoes: m.marcacoes });
          m.restauradoEm = agora();
          m.marcacoes = [];
          st.sujo = true;
          salvar();
          d.close();
          renderizarPagina();
        });
      }
      if (a === 'marcador') {
        const set = new Set(m.marcadores || []);
        if (set.has(st.pagina)) set.delete(st.pagina);
        else set.add(st.pagina);
        m.marcadores = [...set].sort((a, b) => a - b);
        salvar();
        atualizarPagina();
      }
      if (a === 'buscar') {
        const d = dialogo(
          'Buscar no PDF',
          '<form class="bib-bar"><input type="search" required aria-label="Texto"><button>Buscar</button></form><div data-resultados></div>',
        );
        let seq = 0;
        d.querySelector('form').onsubmit = async (e) => {
          e.preventDefault();
          const id = ++seq,
            termo = norm(d.querySelector('input').value.trim());
          const r = d.querySelector('[data-resultados]');
          r.replaceChildren();
          if (!termo) return;
          for (let i = 1; i <= doc.numPages && d.open && id === seq; i++) {
            const page = await doc.getPage(i),
              texto = (await page.getTextContent()).items.map((x) => x.str).join(' ');
            if (id !== seq) return;
            const j = norm(texto).indexOf(termo);
            if (j >= 0) {
              const item = document.createElement('button');
              item.textContent = 'Pág. ' + i + ' · ' + texto.slice(Math.max(0, j - 35), j + 85);
              item.onclick = () => ir(d, i);
              r.append(item);
            }
          }
          if (id === seq)
            d.querySelector('[role=status]').textContent = r.children.length + ' página(s) com o termo.';
        };
        d.querySelector('input').focus();
      }
      if (a === 'indice') {
        const d = dialogo(
          'Índice e páginas',
          '<div class="bib-bar">' +
            (m.marcadores || []).map((n) => btn(String(n), '★ ' + n)).join('') +
            '</div><div data-indice></div><div class="bib-mini"></div>',
        );
        acoes(d, (n) => ir(d, Number(n)));
        const listar = async (entries) => {
          for (const item of entries || []) {
            const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
            if (dest) {
              const n = 1 + (typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]));
              d.querySelector('[data-indice]').insertAdjacentHTML('beforeend', btn(String(n), item.title));
            }
            await listar(item.items);
          }
        };
        await listar(await doc.getOutline());
        const obs = new IntersectionObserver(
          async (entries) => {
            for (const e of entries) {
              if (!e.isIntersecting || !d.open) continue;
              obs.unobserve(e.target);
              const page = await doc.getPage(+e.target.dataset.bib);
              const viewport = page.getViewport({ scale: 100 / page.getViewport({ scale: 1 }).width });
              const canvas = document.createElement('canvas');
              canvas.width = 100;
              canvas.height = viewport.height;
              e.target.prepend(canvas);
              await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            }
          },
          { root: d },
        );
        d.addEventListener('close', () => obs.disconnect());
        for (let i = 1; i <= doc.numPages; i++) {
          const el = document.createElement('button');
          el.dataset.bib = i;
          el.textContent = i;
          d.querySelector('.bib-mini').append(el);
          obs.observe(el);
        }
      }
    });
    function atualizarPagina() {
      if (inicio) paginas.add(st.pagina);
      barra.querySelector('[data-bib=marcador]').textContent =
        (m.marcadores?.includes(st.pagina) ? '★' : '☆') + ' Página';
      m.ultimaLeitura = agora();
    }
    return { atualizarPagina, fechar: () => clearInterval(interval), temTempo: () => decorrido() > 0 };
  }

  function registrarQuestao(b, q, campos) {
    if (!ctx) return;
    const lista = (ctx.state.config.praticaPessoal ||= []);
    let item = lista.find((x) => x.banco === b.id && x.id === q.id);
    if (!item) {
      item = {
        banco: b.id,
        id: q.id,
        planoId: ctx.state.planoAtivoId,
        assunto: b.assunto || b.nome,
        enunciado: q.enunciado,
        alternativas: q.alternativas,
        correta: q.correta,
        comentario: q.comentario,
      };
      lista.unshift(item);
    }
    if (campos.erro) item.falhas = (item.falhas || 0) + 1;
    Object.assign(item, campos, { atualizadoEm: agora() });
    persistir();
    return item;
  }
  function pratica(el, b, q) {
    if (!ctx) return;
    const item = () => ctx.state.config.praticaPessoal?.find((x) => x.banco === b.id && x.id === q.id);
    const bar = document.createElement('div');
    bar.className = 'bib-bar';
    function pintar() {
      const x = item();
      bar.innerHTML =
        btn('duvida', x?.duvida ? '✓ Dúvida' : 'Marcar dúvida') +
        btn('nota', 'Comentário pessoal') +
        btn('fonte', 'Vincular página') +
        (x?.materialId ? btn('pdf', 'Abrir pág. ' + x.pagina) : '') +
        '<small>' +
        esc(x?.nota) +
        '</small>';
    }
    pintar();
    el.append(bar);
    acoes(bar, (a) => {
      const x = item();
      if (a === 'duvida') registrarQuestao(b, q, { duvida: !x?.duvida });
      if (a === 'nota') {
        const nota = prompt('Seu comentário', x?.nota || '');
        if (nota !== null) registrarQuestao(b, q, { nota: nota.slice(0, 2000) });
      }
      if (a === 'fonte') {
        const mats = ativos().filter((m) => !m.url);
        const d = dialogo(
          'Vincular à teoria',
          '<select>' +
            mats.map((m, i) => '<option value="' + i + '">' + esc(m.nome) + '</option>').join('') +
            '</select><input aria-label="Página" type="number" min="1" value="1">' +
            btn('ok', 'Salvar'),
        );
        acoes(d, () => {
          const mat = mats[+d.querySelector('select').value],
            pagina = +d.querySelector('input').value;
          if (!mat || !Number.isInteger(pagina) || pagina < 1 || pagina > mat.totalPaginas)
            throw Error('Selecione um PDF e uma página válida.');
          registrarQuestao(b, q, { materialId: mat.id, pagina });
          d.close();
          pintar();
        });
      }
      if (a === 'pdf')
        return abrir(
          ativos().find((m) => m.id === x.materialId),
          x.pagina,
        );
      pintar();
    });
  }
  function pendentes() {
    return (ctx.state.config.praticaPessoal || []).filter(
      (x) => x.planoId === ctx.state.planoAtivoId && (x.erro || x.duvida || x.manual),
    );
  }
  function simulado() {
    const itens = pendentes();
    const assuntos = [...new Set(itens.map((x) => x.assunto))];
    const d = dialogo(
      'Caderno de erros e simulados',
      '<label>Assunto<select><option value="">Todos</option>' +
        assuntos.map((t) => '<option>' + esc(t) + '</option>').join('') +
        '</select></label><label>Questões<input type="number" min="1" max="100" value="10"></label>' +
        btn('iniciar', 'Iniciar simulado') +
        '<div data-treino></div>',
    );
    const area = d.querySelector('[data-treino]');
    let fila = [],
      i = 0,
      acertos = 0;
    function mostrar() {
      const q = fila[i];
      if (!q) {
        area.textContent = fila.length
          ? acertos + ' acertos em ' + fila.length + ' questões.'
          : 'Ainda não há erros, dúvidas ou questões próprias para esse filtro.';
        return;
      }
      area.innerHTML =
        '<article><small>' +
        (i + 1) +
        ' / ' +
        fila.length +
        ' · ' +
        esc(q.assunto) +
        '</small><p>' +
        esc(q.enunciado) +
        '</p>' +
        q.alternativas.map((t, n) => btn(String(n), t)).join('') +
        '</article>';
    }
    acoes(d, (a, b) => {
      if (a === 'iniciar') {
        const assunto = d.querySelector('select').value;
        fila = itens
          .filter((x) => !assunto || x.assunto === assunto)
          .sort((x, y) => (y.falhas || 0) - (x.falhas || 0))
          .slice(0, Math.min(100, Math.max(1, +d.querySelector('input').value)));
        i = acertos = 0;
        mostrar();
        return;
      }
      if (a === 'proxima') {
        i++;
        mostrar();
        return;
      }
      const q = fila[i];
      if (a === 'pdf') {
        d.close();
        return abrir(
          ativos().find((m) => m.id === q.materialId),
          q.pagina,
        );
      }
      q.erro = +a !== q.correta;
      if (!q.erro) {
        acertos++;
        q.duvida = false;
      } else q.falhas = (q.falhas || 0) + 1;
      q.atualizadoEm = agora();
      persistir();
      area.innerHTML =
        '<article><strong>' +
        (q.erro ? 'Resposta correta · ' + esc(q.alternativas[q.correta]) : 'Você acertou') +
        '</strong><p>' +
        esc(q.comentario) +
        '</p><p>' +
        esc(q.nota) +
        '</p>' +
        (q.materialId ? btn('pdf', 'Consultar teoria') : '') +
        btn('proxima', 'Continuar') +
        '</article>';
    });
  }
  function dados() {
    const { state: s, D } = ctx,
      hoje = D.hojeISO(),
      meta = D.metaSemanal(s, hoje);
    const sessoes = s.sessoes.filter((x) => x.planoId === s.planoAtivoId);
    const revisoes = D.revisoesVisiveis(s);
    const topicos = [];
    for (const disc of s.disciplinas)
      for (const t of disc.topicos || []) {
        if (t.orfao) continue;
        const ss = sessoes.filter((x) => x.topicoId === t.id);
        const soma = (k) => ss.reduce((n, x) => n + (+x[k] || 0), 0);
        const feitas = soma('qFeitas'),
          taxa = feitas ? Math.round((100 * soma('qCertas')) / feitas) : null;
        const rev = revisoes.filter((r) => r.topicoId === t.id);
        const atrasada = rev.some((r) => !r.dataConcluida && r.dataAgendada <= hoje);
        const fim = ['teoria_concluida', 'dominado'].includes(t.status);
        const dominio =
          (fim ? 40 : 0) + (rev.some((r) => r.dataConcluida) ? 20 : 0) + Math.round((taxa || 0) * 0.4);
        topicos.push({ disc, t, taxa, feitas, atrasada, fim, dominio, min: soma('duracaoMin') });
      }
    const proximo = topicos
      .filter((x) => x.atrasada || !x.fim || (x.taxa !== null && x.taxa < 70))
      .sort(
        (a, b) => Number(b.atrasada) - Number(a.atrasada) || (a.taxa ?? 70) - (b.taxa ?? 70) || a.min - b.min,
      )[0];
    const dias = Math.max(
      1,
      Array.from({ length: 7 }, (_, i) => D.addDias(meta.inicio, i)).filter(
        (d) => d >= hoje && !ctx.diaFolgaRotina(d),
      ).length,
    );
    const capacidade =
      ctx.rotinaEstudosAtual().dias[
        ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][new Date(hoje + 'T12:00:00').getDay()]
      ];
    const feitos = sessoes.filter((x) => x.data === hoje).reduce((n, x) => n + x.duracaoMin, 0);
    const alvo = Math.min(
      Math.max(0, (capacidade?.ativo ? capacidade.minutos : 0) - feitos),
      Math.max(0, Math.ceil((meta.horasAlvo * 60 - meta.minutos) / dias)),
    );
    const concluidos = topicos.filter((x) => x.fim && x.min);
    const media = concluidos.reduce((n, x) => n + x.min, 0) / concluidos.length;
    const ritmo =
      sessoes
        .filter((x) => x.data >= D.addDias(hoje, -27) && x.data <= hoje)
        .reduce((n, x) => n + x.duracaoMin, 0) / 28;
    const restantes = topicos.filter((x) => !x.fim).length;
    const previsao = !restantes
      ? 'Sem tópicos pendentes'
      : ritmo && media
        ? D.formatarDataBR(D.addDias(hoje, Math.ceil((restantes * media) / ritmo)))
        : 'Aguardando histórico';
    return { hoje, meta, sessoes, topicos, proximo, alvo, previsao };
  }
  function busca() {
    const { state: s } = ctx;
    const d = dialogo(
      'Buscar no Gabaritei',
      '<input type="search" placeholder="Plano, tópico, PDF, questão ou nota" aria-label="Buscar"><div data-resultados></div>',
    );
    const input = d.querySelector('input'),
      r = d.querySelector('[data-resultados]');
    const itens = [];
    for (const plano of s.planos) {
      itens.push([plano.plano?.concurso, 'planos']);
      for (const disc of plano.disciplinas || [])
        for (const t of disc.topicos || [])
          itens.push([disc.nome + ' · ' + t.nome + ' ' + (t.anotacoes || ''), 'edital']);
    }
    for (const m of ativos()) {
      itens.push([m.nome, m]);
      for (const n of m.marcacoes || []) itens.push([n.texto || n.nota, m, n.pagina]);
    }
    for (const q of s.config.praticaPessoal || []) itens.push([q.enunciado + ' ' + (q.nota || ''), 'stats']);
    let resultados = [];
    input.oninput = () => {
      resultados = itens.filter((x) => x[0] && norm(x[0]).includes(norm(input.value))).slice(0, 60);
      r.innerHTML =
        resultados.map(([nome], i) => btn(String(i), nome.slice(0, 180))).join('') || 'Sem resultados.';
    };
    input.oninput();
    input.focus();
    acoes(d, (a) => {
      const [, dest, p] = resultados[+a];
      d.close();
      if (typeof dest === 'string') location.hash = dest;
      else return abrir(dest, p);
    });
  }
  function painel() {
    const { state: s, D, rota } = ctx;
    const { hoje, meta, sessoes, topicos, proximo, alvo, previsao } = dados();
    const box = document.createElement('section');
    box.className = 'card bib-painel';
    const ciclo = D.cicloAtivo(s);
    const recomendacao = proximo
      ? (proximo.atrasada ? 'Revisar · ' : 'Estudar · ') + esc(proximo.t.nome)
      : 'Plano em dia';
    if (rota === 'planejamento') {
      const atual = ciclo && D.blocoCicloAtual(ciclo);
      const reserva =
        atual && s.plano.reservaRevisao ? Math.round((atual.metaMin * s.plano.reservaRevisao) / 100) : 0;
      const fracas = [...new Set(topicos.filter((x) => x.taxa !== null && x.taxa < 70).map((x) => x.disc.nome))];
      box.innerHTML =
        '<h2>Ciclo e revisões</h2>' +
        (reserva
          ? '<p>Bloco atual · reserve ' +
            reserva +
            ' min para revisar e ' +
            (atual.metaMin - reserva) +
            ' min para avançar.</p>'
          : '') +
        '<p>' +
        recomendacao +
        '</p><p>Meta diária · ' +
        alvo +
        ' min sugeridos para hoje, respeitando sua rotina. Previsão de conclusão · ' +
        previsao +
        '</p><small>Estimativa pelo ritmo dos últimos 28 dias e tempo médio por tópico concluído.</small><p>' +
        esc(
          fracas.length
            ? 'Sugestão · acrescente até 10 min aos blocos de ' + fracas.join(', ')
            : 'Sem disciplinas abaixo de 70% nas questões registradas.',
        ) +
        '</p><div class="bib-bar">' +
        (ciclo && fracas.length ? btn('adaptar', 'Aplicar +10 min') : '') +
        btn('recuperar', 'Redistribuir atrasos') +
        btn('intervalos', 'Intervalos de revisão') +
        (ciclo ? btn('reserva', 'Reservar para revisão · ' + (s.plano.reservaRevisao || 0) + '%') : '') +
        '</div>';
    }
    if (rota === 'stats') {
      const leituras = sessoes.filter((x) => x.leituraPdf);
      const paginas = (lista) => lista.reduce((n, x) => n + x.leituraPdf.paginas.length, 0);
      const tempo = leituras.reduce((n, x) => n + x.duracaoMin, 0);
      const estimativas = ativos()
        .filter((m) => !m.url && vinculo(m))
        .map((m) => {
          const lista = leituras.filter((x) => x.leituraPdf.id === m.id);
          const n = paginas(lista);
          const tempo = lista.reduce((v, x) => v + x.duracaoMin, 0);
          const p = M.progressoLeitura(vinculo(m)?.leitura || m);
          return (
            '<article>' +
            esc(m.nome) +
            ' · ' +
            p.lidas +
            '/' +
            p.totalPaginas +
            ' páginas visitadas · ' +
            (n && tempo
              ? Math.round((n * 60) / tempo) +
                ' pág/h · ' +
                Math.ceil(((p.totalPaginas - p.lidas) * tempo) / n) +
                ' min restantes'
              : 'Sem tempo registrado') +
            '</article>'
          );
        })
        .join('');
      const porDisciplina = s.disciplinas
        .map(
          (d) =>
            '<p>' +
            esc(d.nome) +
            ' · ' +
            paginas(leituras.filter((l) => d.topicos.some((t) => t.id === l.topicoId))) +
            ' páginas</p>',
        )
        .join('');
      const reaproveitados = topicos.filter((x) =>
        ativos().some(
          (m) =>
            m.vinculos?.some((v) => v.planoId === s.planoAtivoId && v.topicoId === x.t.id) &&
            M.contarPlanosVinculados(m) > 1,
        ),
      ).length;
      box.innerHTML =
        '<div class="bib-bar"><h2>Leitura e domínio</h2>' +
        btn('erros', 'Erros e simulados · ' + pendentes().length) +
        '</div><p>' +
        paginas(leituras.filter((x) => x.data === hoje)) +
        ' páginas hoje · ' +
        paginas(leituras.filter((x) => x.data >= meta.inicio)) +
        ' na semana · ' +
        (tempo ? Math.round((paginas(leituras) * 60) / tempo) + ' pág/h' : 'Sem sessões do leitor') +
        '</p><p>' +
        reaproveitados +
        ' de ' +
        topicos.length +
        ' tópicos com material compartilhado entre planos.</p><details><summary>Tempo restante e páginas por disciplina</summary>' +
        estimativas +
        porDisciplina +
        '</details><details><summary>Mapa de dificuldades por assunto</summary><p>Índice estimado · teoria 40%, revisão 20%, acertos 40%. Sem questões, a parcela de acertos fica zerada.</p>' +
        topicos
          .sort((a, b) => a.dominio - b.dominio)
          .map(
            (x) =>
              '<article>' +
              esc(x.disc.nome + ' · ' + x.t.nome) +
              '<progress max="100" value="' +
              x.dominio +
              '"></progress><small>' +
              x.dominio +
              '% · ' +
              (x.taxa === null ? 'Sem questões' : x.taxa + '% de acertos') +
              ' · ' +
              paginas(leituras.filter((l) => l.topicoId === x.t.id)) +
              ' páginas</small></article>',
          )
          .join('') +
        '</details>';
    }
    acoes(box, (a) => {
      if (a === 'buscar') return busca();
      if (a === 'erros') return simulado();
      if (a === 'intervalos') {
        const valor = prompt(
          'Intervalos em dias, separados por vírgulas',
          (D.intervalosRevisaoConfig(s) || D.CURVA_REVISAO_PADRAO_DIAS).join(', '),
        );
        if (!valor) return;
        const valid = D.validarEsquemaRevisao(valor.split(','));
        if (!valid.ok) throw Error(valid.erros.join(' '));
        s.config.revisaoEsquema = { modo: 'custom', dias: valid.dias };
      }
      if (a === 'adaptar') {
        const ids = new Set(topicos.filter((x) => x.taxa !== null && x.taxa < 70).map((x) => x.disc.id));
        for (const b of ciclo.blocos)
          if (
            ids.has(b.disciplinaId) &&
            (b.feitoMin || 0) < b.metaMin &&
            b.metaMin < ctx.rotinaEstudosAtual().maxBloco
          )
            b.metaMin = Math.min(ctx.rotinaEstudosAtual().maxBloco, b.metaMin + 10);
      }
      if (a === 'reserva') {
        const entrada = prompt(
          'Percentual de cada bloco sugerido para revisão (0 a 100)',
          s.plano.reservaRevisao || 0,
        );
        if (entrada === null) return;
        const pct = Number(entrada);
        if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw Error('Informe de 0 a 100.');
        s.plano.reservaRevisao = pct;
      }
      if (a === 'recuperar') {
        const agenda = s.agenda.filter((b) => b.planoId === s.planoAtivoId);
        const atrasados = agenda.filter(
          (b) => b.data < hoje && !b.feito && !b.feitoMin && !b.extra && b.duracaoMin > 0,
        );
        const dias = Array.from({ length: 14 }, (_, i) => D.addDias(hoje, i)).filter(
          (d) => !ctx.diaFolgaRotina(d),
        );
        const rotina = ctx.rotinaEstudosAtual().dias;
        const capacidade = (dia) =>
          rotina[['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][new Date(dia + 'T12:00:00').getDay()]]
            ?.minutos || 0;
        const carga = (dia) =>
          agenda.filter((b) => b.data === dia && !b.feito).reduce((n, b) => n + b.duracaoMin, 0);
        const limite = Math.max(alvo, Math.ceil((meta.horasAlvo * 60) / 7));
        const propostas = [];
        for (const b of atrasados) {
          const total = (dia) =>
            carga(dia) + propostas.filter((x) => x.dia === dia).reduce((n, x) => n + x.b.duracaoMin, 0);
          const dia = dias
            .filter((d) => total(d) + b.duracaoMin <= Math.min(limite, capacidade(d)))
            .sort((a, b) => total(a) - total(b))[0];
          if (dia) propostas.push({ b, dia });
        }
        if (!propostas.length) throw Error('Nenhum bloco atrasado cabe na meta dos próximos 14 dias.');
        if (!confirm('Redistribuir ' + propostas.length + ' blocos não iniciados pelos próximos 14 dias?')) return;
        for (const { b, dia } of propostas) {
          b.data = dia;
          b.atualizadoEm = agora();
        }
      }
      persistir();
      ctx.render();
    });
    return box;
  }

  function montar(c) {
    ctx = c;
    const { conteudo, rota, state } = c;
    if (rota === 'cadernos') {
      if (location.hash.startsWith('#cadernos?')) {
        const params = new URLSearchParams(location.hash.slice(location.hash.indexOf('?') + 1));
        const material = ativos().find(m => !m.url && m.id === params.get('pdf'));
        const link = material?.vinculos?.find(v => v.topicoId === params.get('topico'));
        history.replaceState(history.state, '', '#cadernos');
        if (material && link) {
          const botao = document.createElement('button');
          botao.className = 'botao';
          botao.type = 'button';
          botao.textContent = 'Retomar ' + material.nome + ' · pág. ' + (link.leitura || material).paginaAtual;
          botao.onclick = () => abrir(material, undefined, link).catch(e => c.toast(e.message,'erro'));
          conteudo.querySelector('.qia-cabecalho')?.after(botao);
          if (M.driveConectado() || !material.driveFileId) botao.click();
        } else c.toast('PDF não encontrado. Confira se entrou com a mesma conta e sincronizou o plano.', 'erro');
      }
      const barra = document.createElement('div');
      barra.className = 'bib-bar bib-painel';
      barra.innerHTML =
        btn('biblioteca', 'Biblioteca geral') +
        btn('buscar', 'Buscar') +
        btn('erros', 'Caderno de erros') +
        btn('drive', 'Drive e backup');
      conteudo.querySelector('.qia-cabecalho')?.after(barra);
      acoes(barra, (a) => (a === 'buscar' ? busca() : a === 'erros' ? simulado() : biblioteca()));
    }
    if (rota === 'hoje') {
      const alvo = conteudo.querySelector('.proximo-estudo');
      if (!alvo) return;
      const ultimo = ativos()
        .filter((m) => !m.url && m.ultimaLeitura && vinculo(m))
        .sort((a, b) => b.ultimaLeitura.localeCompare(a.ultimaLeitura))[0];
      if (!alvo.querySelector('.fila-item') && state.disciplinas?.length) {
        const prox = dados().proximo;
        if (prox) {
          const sugestao = document.createElement('p');
          sugestao.className = 'sub';
          sugestao.textContent =
            (prox.atrasada ? 'Revisar · ' : 'Próximo tópico · ') + prox.disc.nome + ' · ' + prox.t.nome;
          alvo.prepend(sugestao);
        }
      }
      if (ultimo) {
        const retomar = document.createElement('button');
        retomar.type = 'button';
        retomar.className = 'botao-quieto';
        retomar.textContent =
          'Retomar ' + ultimo.nome + ' · pág. ' + (vinculo(ultimo)?.leitura || ultimo).paginaAtual;
        retomar.onclick = (e) => {
          e.stopPropagation();
          abrir(ultimo).catch((err) => ctx.toast(err.message, 'erro'));
        };
        alvo.insertBefore(retomar, alvo.querySelector(':scope > .hoje-ainda'));
      }
    }
    if (['planejamento', 'stats'].includes(rota) && state.plano && state.disciplinas?.length) {
      const box = painel();
      conteudo.prepend(box);
    }
  }
  g.addEventListener('keydown', (e) => {
    if (
      ctx &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'k' &&
      !document.querySelector('dialog[open],.pdf-reader-overlay') &&
      !document.body.classList.contains('login-gate')
    ) {
      e.preventDefault();
      busca();
    }
  });
  g.Biblioteca = {
    montar,
    leitor,
    pratica,
    registrarQuestao,
    dados,
    associar(m, url) {
      const id = vinculo(m)?.disciplinaId;
      if (id && confirm('Usar este caderno como destino sugerido para a disciplina?')) {
        (ctx.state.config.cadernosDisciplina ||= {})[id] = 'notebooks/' + url.split('/').pop();
        persistir();
      }
    },
  };
})(window);

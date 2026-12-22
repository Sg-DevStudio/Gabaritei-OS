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
  const confirmar = (opts) =>
    g.EstudoDialogo?.confirmar
      ? g.EstudoDialogo.confirmar(typeof opts === 'string' ? { texto: opts } : opts)
      : Promise.resolve(confirm(typeof opts === 'string' ? opts : opts.texto));
  const solicitar = (opts) =>
    g.EstudoDialogo?.solicitar
      ? g.EstudoDialogo.solicitar(opts)
      : Promise.resolve(prompt(opts.label || opts.titulo || '', opts.valor || ''));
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
  function fecharToastRetomar() {
    document.querySelectorAll('.pdf-retomar-toast').forEach((el) => el.remove());
  }
  function abrir(m, pagina, vinculoExato) {
    if (!m) throw Error('Material indisponível. Confira a lixeira.');
    fecharToastRetomar();
    if (m.url) {
      const url = M.urlMaterialSegura(m.url);
      if (!url) throw Error('O material não tem um endereço HTTPS válido.');
      g.open(url, '_blank', 'noopener,noreferrer');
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
    const disc = vinculo(materiais[0])?.disciplinaId;
    const destino = ctx.state.config.cadernosDisciplina?.[disc];
    if (g.QuestoesIAUI && typeof g.QuestoesIAUI.abrirNotebook === 'function') {
      g.QuestoesIAUI.abrirNotebook({
        materiais,
        arquivos,
        destino,
        usuario: () => g.FirebaseSync?.status?.()?.usuario || null,
        autorizarNotebook: ctx.autorizarNotebook,
        salvarEstado: persistir,
        notificar: ctx.toast,
      });
      return;
    }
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
      bytes = await cliente.baixarBasePdf(m);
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
    const vinculo = (m.vinculos || [])[0];
    const plano = (ctx.state.planos || []).find(p => p.id === vinculo?.planoId);
    const disciplina = plano?.disciplinas?.find(d => d.id === vinculo?.disciplinaId);
    await M.sincronizarMaterial(m, persistir, disciplina?.nome);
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
        const res = await solicitar({
          titulo: 'Adicionar link à biblioteca',
          texto: 'Guarde aulas, leis secas ou documentos externos para consultar junto dos seus materiais.',
          acao: 'Adicionar',
          campos: [
            { id: 'url', label: 'Endereço HTTPS', placeholder: 'https://...', tipo: 'url', obrigatorio: true, max: 600 },
            { id: 'nome', label: 'Nome do material', placeholder: 'Ex.: Lei 8.112/1990 atualizada', obrigatorio: true, max: 160 }
          ],
          validar: (vals) => M.urlMaterialSegura(vals.url) ? '' : 'Informe um endereço HTTPS válido, sem credenciais.'
        });
        if (!res) return;
        ctx.state.materiais.unshift({ ...M.criarMaterial({ nome: res.nome }), url: M.urlMaterialSegura(res.url) });
        lixeira = false;
      }
      if (a === 'origem') {
        const valor = await solicitar({
          titulo: 'Origem do material',
          label: 'Curso, professor, ano ou aula',
          valor: m.origem || '',
          placeholder: 'Ex.: Estratégia · Prof. Herbert · Aula 04',
          obrigatorio: false,
          max: 250,
          acao: 'Salvar'
        });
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
        const remoto = await cliente.baixarBasePdf(m);
        if ((await M.assinaturaPdf(remoto)) !== (await M.assinaturaPdf(await original(m))))
          throw Error('Original diferente. Cópia local preservada.');
        if (await M.pendencia(m)) throw Error('Envio pendente.');
        await M.removerPdfLocal(m.id);
      }
      if (a === 'sync' || a === 'copia') {
        if (
          a === 'copia' &&
          !(await confirmar({
            titulo: 'Salvar cópia no Google Drive?',
            texto: 'O arquivo atual será mantido e uma nova cópia separada será enviada ao Drive.',
            acao: 'Salvar cópia'
          }))
        )
          return;
        await enviar(m, a === 'copia');
        status.textContent = 'Operação concluída.';
      }
      if (a === 'backup') await backup(status);
      if (a === 'copiar') {
        await navigator.clipboard.writeText(d.querySelector('[data-prompt]').value);
        status.textContent = 'Comando copiado.';
      }
      if (a === 'versao') {
        await drive();
        await M.criarClienteDrive(M.obterSessaoDrive().token).garantirPasta();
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
            await enviar(novo);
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
      btn('marcador', '☆ Página') +
      btn('foco', 'Foco') +
      btn('telacheia', 'Tela cheia') +
      btn('resumo', 'Destaques') +
      btn('original', 'Original') +
      btn('timer', '▶ Iniciar') +
      btn('fim', 'Finalizar estudo');
    const studySlot = overlay.querySelector('[data-rd-study-slot]');
    if (studySlot) studySlot.append(barra);
    else overlay.querySelector('.pdf-rd-toolbar').after(barra);
    const btnTelaCheia = barra.querySelector('[data-bib=telacheia]');
    const emTelaCheia = () => document.fullscreenElement === overlay || overlay.classList.contains('pdf-rd-fullscreen');
    const sincronizarTelaCheia = () => {
      const ativo = emTelaCheia();
      overlay.classList.toggle('is-fullscreen', ativo);
      if (btnTelaCheia) {
        btnTelaCheia.textContent = ativo ? 'Sair da tela cheia' : 'Tela cheia';
        btnTelaCheia.setAttribute('aria-pressed', String(ativo));
      }
      renderizarPagina();
    };
    document.addEventListener('fullscreenchange', sincronizarTelaCheia);
    overlay.addEventListener('pdf-rd-fullscreen-change', sincronizarTelaCheia);
    const timer = barra.querySelector('[data-bib=timer]');
    const paginas = new Set();
    let inicio = 0,
      tempo = 0;
    const v = opcoes.vinculo || vinculo(m);
    const timerGlobal = () => g.Timer?.estado?.();
    const mesmoTopico = (e) => !!e && !!v && e.topicoId === v.topicoId && v.planoId === ctx.state.planoAtivoId;
    const decorrido = () => mesmoTopico(timerGlobal()) ? timerGlobal().estudoMs : tempo + (inicio ? Date.now() - inicio : 0);
    const atualizar = () => {
      const t = Math.floor(decorrido() / 1000);
      const e = timerGlobal();
      timer.textContent = (mesmoTopico(e) ? (e.rodando ? 'Ⅱ ' : '▶ ') : (inicio ? 'Ⅱ ' : '▶ ')) +
        (t ? Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') : 'Iniciar');
      timer.title = e && !mesmoTopico(e) ? 'Já existe um cronômetro em outro assunto' : 'Pausar ou retomar o cronômetro';
    };
    const interval = setInterval(atualizar, 1000);
    atualizar();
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
      acoes(d, async (a, b) => {
        if (a === 'exportar')
          return download(
            m.nome + '\n\n' + notas.map((n) => 'Página ' + n.pagina + '\n' + (n.texto || n.nota)).join('\n\n'),
            'Resumo.txt',
            'text/plain;charset=utf-8',
          );
        const n = notas[b.closest('article').dataset.n];
        if (a === 'ir') return ir(d, n.pagina);
        const verso = n.texto || n.nota;
        const { state, D } = ctx;
        if (a === 'card') {
          const frente = await solicitar({
            titulo: 'Criar flashcard do destaque',
            texto: 'Verso: ' + String(verso || '').slice(0, 140),
            label: 'Pergunta do cartão',
            placeholder: 'Ex.: Qual é o prazo legal previsto neste dispositivo?',
            multiline: true,
            max: 400,
            acao: 'Salvar cartão'
          });
          if (!frente?.trim()) return;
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
          const dadosQ = await solicitar({
            titulo: 'Criar questão a partir do destaque',
            texto: 'O destaque salvo entra como a alternativa correta.',
            acao: 'Salvar questão',
            campos: [
              { id: 'frente', label: 'Enunciado da questão', placeholder: 'Escreva a pergunta ou comando', multiline: true, obrigatorio: true, max: 500 },
              { id: 'alternativa', label: 'Alternativa incorreta', placeholder: 'Escreva um distrator plausível', multiline: true, obrigatorio: true, max: 400 }
            ],
            validar: (vals) => vals.alternativa === verso ? 'A alternativa incorreta precisa ser diferente do destaque.' : ''
          });
          if (!dadosQ) return;
          const correta = Math.random() < 0.5 ? 0 : 1;
          registrarQuestao(
            { id: M.novoId('manual'), nome: m.nome },
            {
              id: M.novoId('questao'),
              enunciado: dadosQ.frente,
              alternativas: correta ? [dadosQ.alternativa, verso] : [verso, dadosQ.alternativa],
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
        const e = timerGlobal();
        if (e && !mesmoTopico(e)) throw Error('Há um cronômetro em outro assunto. Encerre-o antes de iniciar este estudo.');
        if (v && v.planoId === ctx.state.planoAtivoId && g.Timer) {
          if (!e) g.Timer.iniciar(v.topicoId, 'cronometro');
          else if (e.rodando) g.Timer.pausar();
          else g.Timer.retomar();
          paginas.add(st.pagina);
          atualizar();
          return;
        }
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
        const timerAtual = timerGlobal();
        if (timerAtual && !mesmoTopico(timerAtual)) throw Error('Há um cronômetro em outro assunto. Encerre-o antes de finalizar este estudo.');
        if (!decorrido()) throw Error('Inicie o cronômetro de estudo antes de finalizar.');
        const duracaoMin = Math.max(1, Math.round(decorrido() / 60000));
        const p = [...(paginas.size ? paginas : new Set([st.pagina]))].sort((a, b) => a - b);
        const topicoValido =
          v && v.planoId === ctx.state.planoAtivoId && ctx.D.topicoPorId(ctx.state, v.topicoId)
            ? v.topicoId
            : null;
        const materialEstudo = {
          nome: m.nome,
          totalPaginas: doc.numPages,
          trecho: ('Páginas ' + p.join(', ')).slice(0, 160),
        };
        if (p.length) {
          Object.assign(materialEstudo, { paginaInicial: p[0], paginaFinal: p.at(-1) });
        }

        if (typeof ctx.abrirRegistro === 'function') {
          if (mesmoTopico(timerAtual)) g.Timer.pausar();
          else { tempo = decorrido(); inicio = 0; }
          atualizar();
          await fecharComConfirmacao(true);
          if (overlay.isConnected) return;
          if (mesmoTopico(timerAtual)) {
            g.Timer.finalizar();
            g.dispatchEvent(new Event('gabaritei-timer-atualizado'));
          }
          ctx.abrirRegistro({
            tipo: 'teoria',
            topicoId: topicoValido,
            duracaoMin,
            mostrarMaterial: true,
            materialInicial: materialEstudo,
            leituraPdf: { id: m.id, paginas: p },
            aoSalvar: () => ctx.render?.(),
          });
          return;
        }

        if (!topicoValido)
          throw Error('Abra o PDF pelo tópico do plano ativo para registrar.');
        const okReg = await confirmar({
          titulo: 'Finalizar estudo do PDF',
          texto: 'Registrar ' + duracaoMin + ' min e ' + p.length + ' página(s) no plano ativo?',
          acao: 'Registrar sessão',
        });
        if (!okReg) return;
        tempo = decorrido();
        inicio = 0;
        await fecharComConfirmacao(true);
        if (overlay.isConnected) return;
        ctx.concluirRegistro({
          tipo: 'teoria',
          topicoId: topicoValido,
          duracaoMin,
          qFeitas: 0,
          qCertas: 0,
          materialEstudo,
          leituraPdf: { id: m.id, paginas: p },
          obs: materialEstudo.trecho,
        });
      }
      if (a === 'foco') {
        const ativo = overlay.classList.toggle('bib-foco');
        b.textContent = ativo ? 'Sair do foco' : 'Foco';
        b.setAttribute('aria-pressed', String(ativo));
        renderizarPagina();
      }
      if (a === 'telacheia') {
        if (emTelaCheia()) {
          overlay.classList.remove('pdf-rd-fullscreen');
          if (document.fullscreenElement === overlay && document.exitFullscreen) {
            document.exitFullscreen().catch(() => sincronizarTelaCheia());
          } else {
            sincronizarTelaCheia();
          }
        } else if (overlay.requestFullscreen) {
          overlay.requestFullscreen().catch(() => {
            overlay.classList.add('pdf-rd-fullscreen');
            sincronizarTelaCheia();
          });
        } else {
          overlay.classList.add('pdf-rd-fullscreen');
          sincronizarTelaCheia();
        }
      }
      if (a === 'resumo') resumo();
      if (a === 'original') {
        const d = dialogo(
          'Original preservado',
          btn('baixar', 'Baixar sem marcações') +
            btn('restaurar', 'Restaurar original') +
            (m.historicoNotas?.length ? btn('historico', 'Recuperar marcações anteriores') : ''),
        );
        acoes(d, async (acao) => {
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
          const okRest = await confirmar({
            titulo: 'Restaurar PDF original?',
            texto: 'Suas marcações atuais ficarão arquivadas no histórico deste material e poderão ser recuperadas depois.',
            acao: 'Restaurar original',
            perigo: true,
          });
          if (!okRest) return;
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
        overlay.dispatchEvent(new CustomEvent('pdf-rd-marcadores-change'));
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
        const marks = (m.marcadores || []).slice().sort((x, y) => x - y);
        const d = dialogo(
          'Índice e páginas',
          '<div class="bib-idx-tabs" role="tablist">' +
            '<button type="button" class="bib-idx-tab" role="tab" data-idx-tab="sumario" aria-selected="true">Sumário <span class="mono" data-idx-cnt-sumario></span></button>' +
            '<button type="button" class="bib-idx-tab" role="tab" data-idx-tab="miniaturas" aria-selected="false">Miniaturas <span class="mono">(' + doc.numPages + ')</span></button>' +
            '<button type="button" class="bib-idx-tab" role="tab" data-idx-tab="marcadores" aria-selected="false">Marcadores <span class="mono">(' + marks.length + ')</span></button>' +
          '</div>' +
          '<div class="bib-indice-lista" data-indice data-idx-pane="sumario"></div>' +
          '<div class="bib-mini" data-idx-pane="miniaturas" hidden></div>' +
          '<div class="bib-marcadores-lista" data-idx-pane="marcadores" hidden>' +
            (marks.length
              ? marks.map((n) => '<button type="button" class="bib-idx-row' + (n === st.pagina ? ' is-current' : '') + '" data-bib="' + n + '"><span class="bib-idx-row-titulo">★ Página ' + n + '</span><span class="bib-idx-row-pag mono">Pág. ' + n + '</span></button>').join('')
              : '<p class="sub">Nenhuma página favoritada ainda. Use <strong>☆ Página</strong> no leitor para marcar.</p>') +
          '</div>',
        );
        const selecionarAbaIdx = (nome) => {
          d.querySelectorAll('[data-idx-tab]').forEach((t) => {
            t.setAttribute('aria-selected', String(t.dataset.idxTab === nome));
          });
          d.querySelectorAll('[data-idx-pane]').forEach((p) => {
            p.hidden = p.dataset.idxPane !== nome;
          });
        };
        d.querySelectorAll('[data-idx-tab]').forEach((t) => {
          t.onclick = () => selecionarAbaIdx(t.dataset.idxTab);
        });
        acoes(d, (n) => {
          const pag = Number(n);
          if (Number.isFinite(pag) && pag >= 1) ir(d, pag);
        });
        const indiceHost = d.querySelector('[data-indice]');
        let totalSumario = 0;
        const listar = async (entries, nivel) => {
          for (const item of entries || []) {
            const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
            if (dest) {
              const n = 1 + (typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]));
              totalSumario++;
              const row = document.createElement('button');
              row.type = 'button';
              row.className = 'bib-idx-row' + (n === st.pagina ? ' is-current' : '');
              row.dataset.bib = String(n);
              row.style.setProperty('--idx-nivel', String(Math.min(3, nivel || 0)));
              const tit = document.createElement('span');
              tit.className = 'bib-idx-row-titulo';
              tit.textContent = item.title || ('Página ' + n);
              const pg = document.createElement('span');
              pg.className = 'bib-idx-row-pag mono';
              pg.textContent = 'Pág. ' + n;
              row.append(tit, pg);
              indiceHost.append(row);
            }
            await listar(item.items, (nivel || 0) + 1);
          }
        };
        await listar(await doc.getOutline(), 0);
        const cntSum = d.querySelector('[data-idx-cnt-sumario]');
        if (cntSum) cntSum.textContent = totalSumario ? '(' + totalSumario + ')' : '';
        if (!totalSumario) {
          indiceHost.innerHTML = '<p class="sub">Este PDF não possui sumário embutido. Use a aba <strong>Miniaturas</strong> para navegar pelas páginas.</p>';
          selecionarAbaIdx('miniaturas');
        }
        const obs = new IntersectionObserver(
          async (entries) => {
            for (const e of entries) {
              if (!e.isIntersecting || !d.open) continue;
              obs.unobserve(e.target);
              const page = await doc.getPage(+e.target.dataset.bib);
              const viewport = page.getViewport({ scale: 120 / page.getViewport({ scale: 1 }).width });
              const canvas = document.createElement('canvas');
              canvas.width = 120;
              canvas.height = viewport.height;
              e.target.prepend(canvas);
              await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            }
          },
          { root: d },
        );
        d.addEventListener('close', () => obs.disconnect());
        const miniHost = d.querySelector('.bib-mini');
        for (let i = 1; i <= doc.numPages; i++) {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'bib-mini-item' + (i === st.pagina ? ' is-current' : '');
          el.dataset.bib = i;
          const lbl = document.createElement('span');
          lbl.className = 'bib-mini-label mono';
          lbl.textContent = 'Pág. ' + i;
          el.append(lbl);
          miniHost.append(el);
          obs.observe(el);
        }
      }
    });
    function atualizarPagina() {
      if (inicio || (mesmoTopico(timerGlobal()) && timerGlobal().rodando)) paginas.add(st.pagina);
      barra.querySelector('[data-bib=marcador]').textContent =
        (m.marcadores?.includes(st.pagina) ? '★' : '☆') + ' Página';
      m.ultimaLeitura = agora();
    }
    return { atualizarPagina, fechar: () => { clearInterval(interval); document.removeEventListener('fullscreenchange', sincronizarTelaCheia); overlay.removeEventListener('pdf-rd-fullscreen-change', sincronizarTelaCheia); }, temTempo: () => !mesmoTopico(timerGlobal()) && decorrido() > 0 };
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
    acoes(bar, async (a) => {
      const x = item();
      if (a === 'duvida') registrarQuestao(b, q, { duvida: !x?.duvida });
      if (a === 'nota') {
        const nota = await solicitar({
          titulo: 'Comentário na questão',
          label: 'Seu comentário',
          valor: x?.nota || '',
          placeholder: 'Anote o raciocínio, pegadinha ou artigo de lei',
          multiline: true,
          obrigatorio: false,
          max: 2000,
          acao: 'Salvar nota'
        });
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
    if (!ctx?.state?.config) return [];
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
    for (const q of s.config.praticaPessoal || []) itens.push([q.enunciado + ' ' + (q.nota || ''), 'cadernos']);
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
  function montar(c) {
    ctx = c;
    const { conteudo, rota, state } = c;
    fecharToastRetomar();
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
      if (
        ultimo &&
        !document.body.classList.contains('login-gate') &&
        !document.querySelector('.pdf-reader-overlay') &&
        !document.querySelector('[data-bloco-abrir-pdf]')
      ) {
        const leitura = vinculo(ultimo)?.leitura || ultimo;
        const pagAtual = Math.max(1, Number(leitura.paginaAtual) || 1);
        const totalPags = Math.max(0, Number(ultimo.totalPaginas || leitura.totalPaginas) || 0);
        const pct = totalPags > 0 ? Math.min(100, Math.round((pagAtual / totalPags) * 100)) : 0;
        const chave = ultimo.id + ':' + pagAtual;
        let dispensado = false;
        try {
          dispensado = sessionStorage.getItem('gabaritei-pdf-retomar-dispensado') === chave;
        } catch (_) {}
        if (!dispensado) {
          const toastEl = document.createElement('aside');
          toastEl.className = 'pdf-retomar-toast';
          toastEl.setAttribute('aria-label', 'Continuar leitura de PDF');
          const subTexto = totalPags > 0 ? 'Pág. ' + pagAtual + ' de ' + totalPags + ' · ' + pct + '%' : 'Pág. ' + pagAtual;
          toastEl.innerHTML =
            '<div class="pdf-retomar-toast-topo">' +
            '<span class="pdf-retomar-badge" aria-hidden="true">PDF</span>' +
            '<div class="pdf-retomar-texto">' +
            '<span class="pdf-retomar-selo">Continuar leitura</span>' +
            '<strong class="pdf-retomar-nome" title="' + esc(ultimo.nome) + '">' + esc(ultimo.nome) + '</strong>' +
            '</div>' +
            '<button type="button" class="pdf-retomar-fechar" aria-label="Dispensar aviso de retomar PDF" title="Dispensar">×</button>' +
            '</div>' +
            (totalPags > 0
              ? '<div class="pdf-retomar-progresso" aria-hidden="true"><span style="width:' + pct + '%"></span></div>'
              : '') +
            '<div class="pdf-retomar-rodape">' +
            '<span class="pdf-retomar-meta">' + esc(subTexto) + '</span>' +
            '<button type="button" class="pdf-retomar-acao">Retomar</button>' +
            '</div>';
          toastEl.querySelector('.pdf-retomar-fechar').onclick = (e) => {
            e.stopPropagation();
            try {
              sessionStorage.setItem('gabaritei-pdf-retomar-dispensado', chave);
            } catch (_) {}
            toastEl.classList.add('saindo');
            setTimeout(() => toastEl.remove(), 170);
          };
          toastEl.querySelector('.pdf-retomar-acao').onclick = (e) => {
            e.stopPropagation();
            fecharToastRetomar();
            abrir(ultimo).catch((err) => ctx.toast(err.message, 'erro'));
          };
          document.body.append(toastEl);
        }
      }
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
    abrirBiblioteca: () => biblioteca(),
    abrirErros: () => simulado(),
    abrirBusca: () => busca(),
    abrirMaterial: (materialId, pagina, vinculoExato) => {
      if (!ctx) return Promise.resolve();
      const m = ativos().find((item) => item.id === materialId);
      if (!m) {
        ctx.toast('PDF não encontrado na biblioteca.', 'erro');
        return Promise.resolve();
      }
      return Promise.resolve(abrir(m, pagina, vinculoExato)).catch((err) => ctx.toast(err.message, 'erro'));
    },
    contarErros: () => pendentes().length,
    async associar(m, url) {
      const id = vinculo(m)?.disciplinaId;
      if (
        id &&
        (await confirmar({
          titulo: 'Salvar destino no NotebookLM?',
          texto: 'Usar este caderno como destino sugerido sempre que enviar materiais desta disciplina?',
          acao: 'Usar como padrão',
        }))
      ) {
        (ctx.state.config.cadernosDisciplina ||= {})[id] = 'notebooks/' + url.split('/').pop();
        persistir();
      }
    },
  };
})(window);

(function (global) {
  'use strict';

  const CORES = [
    { hex: '#FACC15', nome: 'Amarelo' },
    { hex: '#4ADE80', nome: 'Verde' },
    { hex: '#F472B6', nome: 'Rosa' },
    { hex: '#60A5FA', nome: 'Azul' },
  ];

  let pdfJsPromise = null;
  let pdfLibPromise = null;
  let overlayAtual = null;
  let abrindoPdf = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  }

  function carregarPdfJs() {
    if (!pdfJsPromise) {
      pdfJsPromise = import('../assets/vendor/pdf.min.mjs')
        .then((lib) => {
          lib.GlobalWorkerOptions.workerSrc = new URL('assets/vendor/pdf.worker.min.mjs', document.baseURI).href;
          return lib;
        })
        .catch((err) => {
          pdfJsPromise = null;
          throw err;
        });
    }
    return pdfJsPromise;
  }

  function carregarPdfLib() {
    if (global.PDFLib) return Promise.resolve(global.PDFLib);
    if (!pdfLibPromise) {
      pdfLibPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'assets/vendor/pdf-lib-1.17.1.min.js';
        script.onload = () => resolve(global.PDFLib);
        script.onerror = () => {
          pdfLibPromise = null;
          script.remove();
          reject(new Error('N\u00e3o foi poss\u00edvel carregar o gravador de PDF.'));
        };
        document.head.appendChild(script);
      });
    }
    return pdfLibPromise;
  }

  async function abrir(opcoes) {
    const M = global.GabariteiMateriais;
    const { material, subtitulo, onSalvarEstado, onEnviarNotebook, onNotificar, autorizarDrive } = opcoes;
    if (!material) return;
    if (overlayAtual || abrindoPdf) return;
    abrindoPdf = true;
    try {

    let bytes = await M.lerPdfLocal(material.id, { base: true });
    if (!bytes && material.driveFileId && M.driveConectado()) {
      try {
        if (onNotificar) onNotificar('Baixando PDF do Google Drive\u2026');
        const cliente = M.criarClienteDrive(M.obterSessaoDrive().token);
        const versaoAntes = material.driveModifiedTime;
        bytes = await cliente.baixarBasePdf(material);
        if (material.hash && (await M.assinaturaPdf(bytes)) !== material.hash)
          throw Error('O original mudou no Drive. Importe como nova versão.');
        await M.salvarPdfLocal(material.id, bytes, { comoBase: true });
        if (material.driveModifiedTime && material.driveModifiedTime !== versaoAntes) {
          try { onSalvarEstado?.(); } catch (_) {}
        }
      } catch (e) {
        if (onNotificar)
          onNotificar(e.message || 'N\u00e3o foi poss\u00edvel baixar o PDF do Google Drive.', 'erro');
        return;
      }
    }
    if (!bytes) {
      if (material.driveFileId && typeof autorizarDrive === 'function') {
        try {
          if (onNotificar) onNotificar('Conectando ao Google Drive para baixar o PDF\u2026');
          const token = await autorizarDrive();
          const cliente = M.criarClienteDrive(token);
          const pastaId = await cliente.garantirPasta();
          M.definirSessaoDrive(token, pastaId);
          const versaoAntes = material.driveModifiedTime;
          bytes = await cliente.baixarBasePdf(material);
          if (material.hash && (await M.assinaturaPdf(bytes)) !== material.hash)
            throw Error('O original mudou no Drive. Importe como nova versão.');
          await M.salvarPdfLocal(material.id, bytes, { comoBase: true });
          if (material.driveModifiedTime && material.driveModifiedTime !== versaoAntes) {
            try { onSalvarEstado?.(); } catch (_) {}
          }
        } catch (e) {
          if (onNotificar)
            onNotificar(e.message || 'Este PDF ainda n\u00e3o est\u00e1 baixado neste aparelho.', 'erro');
          return;
        }
      } else {
        if (onNotificar)
          onNotificar(
            'Este PDF n\u00e3o est\u00e1 no cache deste aparelho. Reenvie ou conecte o Google Drive.',
            'erro',
          );
        return;
      }
    }

    const pdfjs = await carregarPdfJs();
    const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    const filaInicial = await M.pendencia(material);
    let pendente = !!filaInicial;
    let confirmacao = await M.confirmacaoLocal(material);
    let falhaLocal = false;
    let gravaLocal = Promise.resolve();
    let envioAtual;
    let autoSaveTimer;
    if (filaInicial?.rascunho) {
      material.marcacoes = filaInicial.rascunho.marcacoes;
      material.marcacoesRemovidas = filaInicial.rascunho.removidas;
    }
    const totalPaginas = doc.numPages;
    if (!Array.isArray(material.marcacoes)) material.marcacoes = [];

    const leitura = opcoes.vinculo?.leitura || material;
    const st = {
      pagina: Math.max(1, Math.min(totalPaginas, opcoes.pagina || leitura.paginaAtual || 1)),
      zoom: 1.0,
      ferramenta: 'highlight',
      cor: CORES[0].hex,
      painelAberto: !global.matchMedia('(max-width:850px)').matches,
      sujo: false,
      salvando: false,
      notaAbertaId: null,
      renderTask: null,
      desenhando: false,
      tracoAtual: [],
      caixaInicio: null,
    };

    const overlay = document.createElement('div');
    overlay.className = 'pdf-reader-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Leitor de PDF: ' + material.nome);
    overlay.innerHTML = `
      <header class="pdf-rd-top">
        <div class="pdf-rd-top-left">
          <button type="button" class="pdf-rd-btn" data-rd-fechar>\u2190 Voltar</button>
          <div class="pdf-rd-title-wrap">
            <strong>${esc(material.nome)}</strong>
            <small>${esc(subtitulo || 'Biblioteca de Materiais')}</small>
          </div>
        </div>
        <div class="pdf-rd-tools">
          <button type="button" class="pdf-rd-tool" data-rd-tool="select" aria-pressed="false" title="Selecionar texto normalmente para copiar ou sublinhar">Selecionar</button>
          <button type="button" class="pdf-rd-tool" data-rd-tool="highlight" aria-pressed="true">Marca-texto</button>
          <div class="pdf-rd-colors" role="group" aria-label="Cor da marca\u00e7\u00e3o">
            ${CORES.map((c, i) => `<button type="button" class="pdf-rd-swatch" data-rd-cor="${c.hex}" aria-label="${c.nome}" aria-pressed="${i === 0 ? 'true' : 'false'}" style="background:${c.hex}"></button>`).join('')}
          </div>
          <button type="button" class="pdf-rd-tool" data-rd-tool="underline" aria-pressed="false">Sublinhado</button>
          <button type="button" class="pdf-rd-tool" data-rd-tool="ink" aria-pressed="false">Caneta</button>
          <button type="button" class="pdf-rd-tool" data-rd-tool="note" aria-pressed="false">Nota</button>
          <button type="button" class="pdf-rd-tool" data-rd-tool="eraser" aria-pressed="false">Borracha</button>
          <button type="button" class="pdf-rd-tool" data-rd-undo title="Desfazer \u00faltima marca\u00e7\u00e3o desta p\u00e1gina">Desfazer</button>
        </div>
        <div class="pdf-rd-top-right">
          <div class="pdf-rd-pager">
            <button type="button" class="pdf-rd-icon-btn" data-rd-prev aria-label="P\u00e1gina anterior">\u2039</button>
            <span class="pdf-rd-page-label mono" data-rd-page-info>${st.pagina} / ${totalPaginas}</span>
            <button type="button" class="pdf-rd-icon-btn" data-rd-next aria-label="Pr\u00f3xima p\u00e1gina">\u203a</button>
          </div>
          <button type="button" class="pdf-rd-btn pdf-rd-mobile-more" data-rd-mobile-more aria-expanded="false">Mais \u25be</button>
          <button type="button" class="pdf-rd-btn pdf-rd-secondary-action" data-rd-baixar title="Baixar c\u00f3pia do PDF com marca\u00e7\u00f5es">Baixar PDF</button>
          <button type="button" class="pdf-rd-btn pdf-rd-btn-save pdf-rd-secondary-action" data-rd-salvar></button>
        </div>
      </header>
      <div class="pdf-rd-toolbar">
        <div class="pdf-rd-study-slot" data-rd-study-slot></div>
        <div class="pdf-rd-zoom">
          <button type="button" class="pdf-rd-icon-btn" data-rd-zoom-out aria-label="Diminuir zoom">\u2212</button>
          <span class="mono" data-rd-zoom-label>100%</span>
          <button type="button" class="pdf-rd-icon-btn" data-rd-zoom-in aria-label="Aumentar zoom">+</button>
          <button type="button" class="pdf-rd-tool" data-rd-toggle-panel aria-pressed="true">Painel</button>
        </div>
      </div>
      <div class="pdf-rd-body">
        <div class="pdf-rd-fs-edge" data-rd-fs-edge aria-hidden="true"></div>
        <aside class="pdf-rd-side" data-rd-side aria-label="Navega\u00e7\u00e3o e anota\u00e7\u00f5es do PDF">
          <div class="pdf-rd-side-tabs" role="tablist">
            <button type="button" class="pdf-rd-side-tab" role="tab" data-rd-side-tab="sumario" aria-selected="true">Sum\u00e1rio</button>
            <button type="button" class="pdf-rd-side-tab" role="tab" data-rd-side-tab="paginas" aria-selected="false">P\u00e1ginas</button>
            <button type="button" class="pdf-rd-side-tab" role="tab" data-rd-side-tab="notas" aria-selected="false">Notas <span class="pdf-rd-side-badge mono" data-rd-notas-count hidden>0</span></button>
            <button type="button" class="pdf-rd-side-hide" data-rd-hide-panel title="Esconder painel lateral" aria-label="Esconder painel lateral">\u00ab</button>
          </div>
          <div class="pdf-rd-side-pane" data-rd-side-pane="sumario">
            <div class="pdf-rd-outline-list" data-rd-outline-list>
              <p class="pdf-rd-side-empty">Carregando sum\u00e1rio\u2026</p>
            </div>
          </div>
          <div class="pdf-rd-side-pane" data-rd-side-pane="paginas" hidden>
            <div class="pdf-rd-pages-filter">
              <button type="button" class="pdf-rd-filter-pill" data-rd-pages-filter="todas" aria-pressed="true">Todas <span class="mono">(${totalPaginas})</span></button>
              <button type="button" class="pdf-rd-filter-pill" data-rd-pages-filter="favoritas" aria-pressed="false">\u2605 Favoritas <span class="mono" data-rd-fav-count>(0)</span></button>
            </div>
            <div class="pdf-rd-thumbs" data-rd-thumbs></div>
          </div>
          <div class="pdf-rd-side-pane" data-rd-side-pane="notas" hidden>
            <div class="pdf-rd-side-list" data-rd-side-list></div>
          </div>
          <div class="pdf-rd-side-foot">
            <button type="button" class="pdf-rd-btn pdf-rd-btn-nlm" data-rd-notebooklm title="Enviar este PDF ao NotebookLM">
              <img src="assets/ferramentas/logo-notebooklm.svg" width="15" height="15" alt="">
              <span>Enviar ao NotebookLM</span>
            </button>
          </div>
        </aside>
        <div class="pdf-rd-stage-wrap">
          <div class="pdf-rd-page-shell" data-rd-shell>
            <canvas class="pdf-rd-canvas" data-rd-canvas></canvas>
            <div class="pdf-rd-text-layer" data-rd-text></div>
            <svg class="pdf-rd-annot-svg" data-rd-svg viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg>
            <div class="pdf-rd-notes-layer" data-rd-notes></div>
            <div class="pdf-rd-interact-layer" data-rd-interact></div>
          </div>
        </div>
      </div>
    `;

    const elementoAnterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const fundoInerte = [];
    Array.from(document.body.children).forEach((el) => {
      if (el === overlay || el.id === 'qia-notebook-pdf' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
      fundoInerte.push({ el, inert: !!el.inert, ariaHidden: el.getAttribute('aria-hidden') });
      el.inert = true;
      el.setAttribute('aria-hidden', 'true');
    });
    document.body.appendChild(overlay);
    overlayAtual = overlay;
    document.body.classList.add('pdf-reader-open');
    const btnFecharInicial = overlay.querySelector('[data-rd-fechar]');
    if (btnFecharInicial) btnFecharInicial.focus({ preventScroll: true });

    const canvas = overlay.querySelector('[data-rd-canvas]');
    const textLayer = overlay.querySelector('[data-rd-text]');
    const annotSvg = overlay.querySelector('[data-rd-svg]');
    const notesLayer = overlay.querySelector('[data-rd-notes]');
    const interactLayer = overlay.querySelector('[data-rd-interact]');
    const shell = overlay.querySelector('[data-rd-shell]');
    const pageInfo = overlay.querySelector('[data-rd-page-info]');
    const zoomLabel = overlay.querySelector('[data-rd-zoom-label]');
    const saveBtn = overlay.querySelector('[data-rd-salvar]');
    const side = overlay.querySelector('[data-rd-side]');
    const sideList = overlay.querySelector('[data-rd-side-list]');
    const outlineList = overlay.querySelector('[data-rd-outline-list]');
    const thumbsHost = overlay.querySelector('[data-rd-thumbs]');
    const notasCountEl = overlay.querySelector('[data-rd-notas-count]');
    const favCountEl = overlay.querySelector('[data-rd-fav-count]');
    let abaPainel = 'sumario';
    let filtroPaginas = 'todas';
    let thumbsMontadas = false;
    let thumbObserver = null;
    let noteComposerEl = null;

    function fecharEditorNota() {
      if (noteComposerEl) {
        noteComposerEl.remove();
        noteComposerEl = null;
      }
    }

    function abrirEditorNota(nx, ny) {
      fecharEditorNota();
      const box = document.createElement('form');
      box.className = 'pdf-rd-note-composer';
      box.setAttribute('aria-label', 'Nova nota na p\u00e1gina ' + st.pagina);
      const corNota = st.cor || '#FACC15';
      box.innerHTML =
        '<div class="pdf-rd-nc-head">' +
          '<span class="pdf-rd-nc-title"><i style="background:' + esc(corNota) + '"></i>Nota \u00b7 P\u00e1gina ' + st.pagina + '</span>' +
          '<button type="button" class="pdf-rd-nc-x" data-nc-cancel aria-label="Fechar">\u00d7</button>' +
        '</div>' +
        '<textarea class="pdf-rd-nc-input" rows="3" maxlength="600" placeholder="Escreva sua anota\u00e7\u00e3o sobre este trecho\u2026"></textarea>' +
        '<div class="pdf-rd-nc-foot">' +
          '<span class="pdf-rd-nc-hint">Ctrl+Enter salva</span>' +
          '<div class="pdf-rd-nc-actions">' +
            '<button type="button" class="pdf-rd-nc-btn" data-nc-cancel>Cancelar</button>' +
            '<button type="submit" class="pdf-rd-nc-btn is-primary">Salvar nota</button>' +
          '</div>' +
        '</div>';
      const leftPct = Math.max(4, Math.min(62, nx * 100));
      const topPct = Math.max(4, Math.min(72, ny * 100));
      box.style.left = leftPct.toFixed(1) + '%';
      box.style.top = topPct.toFixed(1) + '%';
      shell.append(box);
      noteComposerEl = box;
      const ta = box.querySelector('textarea');
      const salvarNota = () => {
        const texto = (ta.value || '').trim();
        fecharEditorNota();
        if (!texto) return;
        const id = M.novoId('ann');
        st.notaAbertaId = id;
        adicionarMarcacao({
          id,
          tipo: 'note',
          cor: corNota,
          x: nx,
          y: ny,
          nota: texto.slice(0, 600),
        });
      };
      box.onsubmit = (e) => { e.preventDefault(); salvarNota(); };
      box.querySelectorAll('[data-nc-cancel]').forEach((b) => { b.onclick = fecharEditorNota; });
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fecharEditorNota(); }
        else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); salvarNota(); }
      });
      box.addEventListener('pointerdown', (e) => e.stopPropagation());
      ta.focus();
    }

    function selecionarAbaPainel(aba) {
      abaPainel = aba;
      overlay.querySelectorAll('[data-rd-side-tab]').forEach((t) => {
        t.setAttribute('aria-selected', String(t.dataset.rdSideTab === aba));
      });
      overlay.querySelectorAll('[data-rd-side-pane]').forEach((p) => {
        p.hidden = p.dataset.rdSidePane !== aba;
      });
      if (aba === 'paginas') montarMiniaturas();
      destacarPaginaAtivaNoPainel();
    }

    function destacarPaginaAtivaNoPainel() {
      const favs = new Set(material.marcadores || []);
      if (favCountEl) favCountEl.textContent = '(' + favs.size + ')';
      if (outlineList) {
        let ativoIdx = -1;
        const itens = Array.from(outlineList.querySelectorAll('[data-rd-outline-pag]'));
        itens.forEach((el, idx) => {
          const p = Number(el.dataset.rdOutlinePag);
          if (p <= st.pagina) ativoIdx = idx;
        });
        itens.forEach((el, idx) => el.classList.toggle('is-current', idx === ativoIdx));
      }
      if (thumbsHost) {
        thumbsHost.querySelectorAll('[data-rd-thumb-pag]').forEach((el) => {
          const p = Number(el.dataset.rdThumbPag);
          const isFav = favs.has(p);
          el.classList.toggle('is-current', p === st.pagina);
          el.classList.toggle('is-fav', isFav);
          const star = el.querySelector('.pdf-rd-thumb-star');
          if (star) star.hidden = !isFav;
          el.hidden = filtroPaginas === 'favoritas' && !isFav;
        });
        const vazioEl = thumbsHost.querySelector('[data-rd-fav-empty]');
        if (filtroPaginas === 'favoritas' && favs.size === 0) {
          if (!vazioEl) {
            const p = document.createElement('p');
            p.className = 'pdf-rd-side-empty';
            p.dataset.rdFavEmpty = '1';
            p.textContent = 'Nenhuma p\u00e1gina favoritada ainda. Clique em \u2606 P\u00e1gina para marcar.';
            thumbsHost.append(p);
          }
        } else if (vazioEl) {
          vazioEl.remove();
        }
      }
    }

    function montarMiniaturas() {
      if (thumbsMontadas || !thumbsHost) return;
      thumbsMontadas = true;
      thumbObserver = new IntersectionObserver(
        async (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting || !overlay.isConnected) continue;
            thumbObserver.unobserve(e.target);
            const num = Number(e.target.dataset.rdThumbPag);
            try {
              const page = await doc.getPage(num);
              const vp1 = page.getViewport({ scale: 1 });
              const vp = page.getViewport({ scale: 112 / vp1.width });
              const c = document.createElement('canvas');
              c.width = Math.round(vp.width);
              c.height = Math.round(vp.height);
              const slot = e.target.querySelector('.pdf-rd-thumb-frame');
              if (slot) {
                slot.replaceChildren(c);
                await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
              }
            } catch (_) {}
          }
        },
        { root: thumbsHost.parentElement, rootMargin: '120px' },
      );
      for (let i = 1; i <= totalPaginas; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pdf-rd-thumb';
        btn.dataset.rdThumbPag = String(i);
        btn.innerHTML =
          '<span class="pdf-rd-thumb-frame"><span class="pdf-rd-thumb-skel"></span></span>' +
          '<span class="pdf-rd-thumb-meta"><span class="mono">P\u00e1g. ' + i + '</span><span class="pdf-rd-thumb-star" hidden>\u2605</span></span>';
        btn.onclick = () => irParaPagina(i);
        thumbsHost.append(btn);
        thumbObserver.observe(btn);
      }
      destacarPaginaAtivaNoPainel();
    }

    async function carregarSumarioLateral() {
      if (!outlineList) return;
      try {
        const outline = await doc.getOutline();
        const itens = [];
        const percorrer = async (lista, nivel) => {
          for (const item of lista || []) {
            let dest = item.dest;
            if (typeof dest === 'string') dest = await doc.getDestination(dest);
            if (Array.isArray(dest) && dest[0] != null) {
              const pag = 1 + (typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]));
              if (Number.isFinite(pag) && pag >= 1) {
                itens.push({ titulo: item.title || ('P\u00e1gina ' + pag), pag, nivel: Math.min(3, nivel) });
              }
            }
            if (item.items && item.items.length) await percorrer(item.items, nivel + 1);
          }
        };
        await percorrer(outline, 0);
        if (!overlay.isConnected) return;
        if (!itens.length) {
          outlineList.innerHTML =
            '<p class="pdf-rd-side-empty">Este PDF n\u00e3o possui sum\u00e1rio embutido. Use <strong>P\u00e1ginas</strong> para navegar pelas miniaturas.</p>';
          if (abaPainel === 'sumario') {
            selecionarAbaPainel(material.marcacoes.length ? 'notas' : 'paginas');
          }
          return;
        }
        outlineList.replaceChildren();
        itens.forEach((it) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'pdf-rd-outline-item';
          btn.dataset.rdOutlinePag = String(it.pag);
          btn.style.setProperty('--rd-lvl', String(it.nivel));
          const spanTit = document.createElement('span');
          spanTit.className = 'pdf-rd-outline-title';
          spanTit.textContent = it.titulo;
          const spanPag = document.createElement('span');
          spanPag.className = 'pdf-rd-outline-page mono';
          spanPag.textContent = 'p. ' + it.pag;
          btn.append(spanTit, spanPag);
          btn.onclick = () => irParaPagina(it.pag);
          outlineList.append(btn);
        });
        destacarPaginaAtivaNoPainel();
      } catch (_) {
        if (outlineList && overlay.isConnected) {
          outlineList.innerHTML = '<p class="pdf-rd-side-empty">Sum\u00e1rio indispon\u00edvel neste PDF.</p>';
          if (abaPainel === 'sumario') selecionarAbaPainel('paginas');
        }
      }
    }

    overlay.querySelectorAll('[data-rd-side-tab]').forEach((t) => {
      t.onclick = () => selecionarAbaPainel(t.dataset.rdSideTab);
    });
    overlay.querySelectorAll('[data-rd-pages-filter]').forEach((f) => {
      f.onclick = () => {
        filtroPaginas = f.dataset.rdPagesFilter;
        overlay.querySelectorAll('[data-rd-pages-filter]').forEach((b) => {
          b.setAttribute('aria-pressed', String(b.dataset.rdPagesFilter === filtroPaginas));
        });
        destacarPaginaAtivaNoPainel();
      };
    });
    overlay.addEventListener('pdf-rd-marcadores-change', destacarPaginaAtivaNoPainel);

    function atualizarBotaoSalvar() {
      if (st.salvando) {
        saveBtn.textContent = 'Salvando PDF\u2026';
        saveBtn.disabled = true;
        return;
      }
      saveBtn.disabled = false;
      if (st.sujo) {
        saveBtn.textContent = falhaLocal ? 'Falha local · Tentar salvar' : 'Salvando neste navegador…';
        saveBtn.classList.add('is-dirty');
      } else if (pendente) {
        saveBtn.textContent = 'Pendente · Tentar sincronizar';
      } else if (confirmacao && confirmacao.arquivo === material.driveFileId && confirmacao.versao === material.driveModifiedTime) {
        saveBtn.textContent = 'Salvo no Google Drive';
        saveBtn.classList.remove('is-dirty');
      } else {
        saveBtn.textContent = 'Sem alterações pendentes';
        saveBtn.classList.remove('is-dirty');
      }
    }

    function atualizarFerramentas() {
      overlay.querySelectorAll('[data-rd-tool]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.rdTool === st.ferramenta));
      });
      overlay.querySelectorAll('[data-rd-cor]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.rdCor === st.cor));
      });
      shell.dataset.tool = st.ferramenta;
      interactLayer.style.pointerEvents =
        st.ferramenta === 'ink' || st.ferramenta === 'note' || st.ferramenta === 'eraser' ? 'auto' : 'none';
      if (typeof esconderMenuSelecao === 'function') esconderMenuSelecao();
      textLayer.style.pointerEvents =
        st.ferramenta === 'select' || st.ferramenta === 'highlight' || st.ferramenta === 'underline' ? 'auto' : 'none';
      annotSvg.style.pointerEvents = st.ferramenta === 'eraser' ? 'auto' : 'none';
    }

    function desenharAnotacoes() {
      const daPagina = material.marcacoes.filter((a) => a && a.pagina === st.pagina);
      const svgParts = [];
      notesLayer.innerHTML = '';

      daPagina.forEach((ann) => {
        if (ann.tipo === 'highlight' && Array.isArray(ann.rects)) {
          ann.rects.forEach((r) => {
            svgParts.push(
              `<rect data-ann-id="${esc(ann.id)}" x="${(r.x * 1000).toFixed(2)}" y="${(r.y * 1000).toFixed(2)}" width="${(r.w * 1000).toFixed(2)}" height="${(r.h * 1000).toFixed(2)}" fill="${esc(ann.cor || '#FACC15')}" fill-opacity="0.36" rx="2" class="pdf-rd-hit"/>`,
            );
          });
        } else if (ann.tipo === 'underline' && Array.isArray(ann.rects)) {
          ann.rects.forEach((r) => {
            const y2 = ((r.y + r.h) * 1000).toFixed(2);
            svgParts.push(
              `<line data-ann-id="${esc(ann.id)}" x1="${(r.x * 1000).toFixed(2)}" y1="${y2}" x2="${((r.x + r.w) * 1000).toFixed(2)}" y2="${y2}" stroke="${esc(ann.cor || '#2454D6')}" stroke-width="3.2" stroke-linecap="round" class="pdf-rd-hit"/>`,
            );
          });
        } else if (ann.tipo === 'ink' && Array.isArray(ann.pontos) && ann.pontos.length > 1) {
          const pts = ann.pontos.map((p) => `${(p[0] * 1000).toFixed(1)},${(p[1] * 1000).toFixed(1)}`).join(' ');
          svgParts.push(
            `<polyline data-ann-id="${esc(ann.id)}" points="${pts}" fill="none" stroke="${esc(ann.cor || '#2454D6')}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.88" class="pdf-rd-hit"/>`,
          );
        } else if (ann.tipo === 'note') {
          const pin = document.createElement('div');
          pin.className = 'pdf-rd-note-pin' + (st.notaAbertaId === ann.id ? ' is-open' : '');
          pin.style.left = (Math.min(0.92, Math.max(0.03, ann.x || 0.85)) * 100).toFixed(2) + '%';
          pin.style.top = (Math.min(0.92, Math.max(0.03, ann.y || 0.15)) * 100).toFixed(2) + '%';
          pin.innerHTML = `<button type="button" class="pdf-rd-note-dot" title="Ver nota">\ud83d\udcdd</button>
            <div class="pdf-rd-note-card">
              <div class="pdf-rd-note-card-head"><strong>Nota \u00b7 P\u00e1g. ${ann.pagina}</strong><button type="button" data-del-note aria-label="Excluir nota">\u00d7</button></div>
              <p>${esc(ann.nota || '')}</p>
            </div>`;
          pin.querySelector('.pdf-rd-note-dot').onclick = (e) => {
            e.stopPropagation();
            if (st.ferramenta === 'eraser') {
              removerMarcacao(ann.id);
              return;
            }
            st.notaAbertaId = st.notaAbertaId === ann.id ? null : ann.id;
            desenharAnotacoes();
          };
          pin.querySelector('[data-del-note]').onclick = (e) => {
            e.stopPropagation();
            removerMarcacao(ann.id);
          };
          notesLayer.appendChild(pin);
        }
      });

      if (st.desenhando && st.tracoAtual.length > 1) {
        const pts = st.tracoAtual.map((p) => `${(p[0] * 1000).toFixed(1)},${(p[1] * 1000).toFixed(1)}`).join(' ');
        svgParts.push(
          `<polyline points="${pts}" fill="none" stroke="${esc(st.cor)}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.88"/>`,
        );
      }

      annotSvg.innerHTML = svgParts.join('');
      atualizarPainelLateral();
    }

    function atualizarPainelLateral() {
      const ordenadas = material.marcacoes.slice().sort((a, b) => (a.pagina || 0) - (b.pagina || 0));
      if (notasCountEl) {
        notasCountEl.textContent = String(ordenadas.length);
        notasCountEl.hidden = ordenadas.length === 0;
      }
      destacarPaginaAtivaNoPainel();
      if (!ordenadas.length) {
        sideList.innerHTML =
          '<p class="pdf-rd-side-empty">Selecione um trecho do PDF com o Marca-texto, use a Caneta ou clique com a ferramenta Nota para criar suas marca\u00e7\u00f5es.</p>';
        return;
      }
      sideList.innerHTML = ordenadas
        .map((ann) => {
          const rotulo =
            ann.tipo === 'highlight'
              ? 'Marca-texto'
              : ann.tipo === 'underline'
                ? 'Sublinhado'
                : ann.tipo === 'ink'
                  ? 'Desenho \u00e0 caneta'
                  : 'Nota de margem';
          const corpo = ann.tipo === 'note' ? ann.nota : ann.texto || 'Trecho marcado na p\u00e1gina';
          return `<div class="pdf-rd-side-item" data-jump-page="${ann.pagina}">
          <div class="pdf-rd-side-item-head">
            <span class="pdf-rd-side-tag"><i style="background:${esc(ann.cor || '#FACC15')}"></i>P\u00e1g. ${ann.pagina} \u00b7 ${rotulo}</span>
            <button type="button" data-side-del="${esc(ann.id)}" aria-label="Remover marca\u00e7\u00e3o">\u00d7</button>
          </div>
          <p>${esc(String(corpo || '').slice(0, 180))}</p>
        </div>`;
        })
        .join('');
      sideList.querySelectorAll('[data-jump-page]').forEach((el) => {
        el.onclick = (e) => {
          if (e.target.closest('[data-side-del]')) return;
          irParaPagina(Number(el.dataset.jumpPage));
        };
      });
      sideList.querySelectorAll('[data-side-del]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          removerMarcacao(btn.dataset.sideDel);
        };
      });
    }

    function adicionarMarcacao(ann) {
      material.marcacoes.push(
        Object.assign({ id: M.novoId('ann'), pagina: st.pagina, criadoEm: new Date().toISOString() }, ann),
      );
      material.atualizadoEm = new Date().toISOString();
      registrarEdicao();
      desenharAnotacoes();
    }

    function removerMarcacao(id) {
      const antes = material.marcacoes.length;
      material.marcacoes = material.marcacoes.filter((a) => a && a.id !== id);
      if (material.marcacoes.length !== antes) {
        (material.marcacoesRemovidas ||= []).push(id);
        registrarEdicao();
        if (st.notaAbertaId === id) st.notaAbertaId = null;
        atualizarBotaoSalvar();
        desenharAnotacoes();
      }
    }

    let seqRender = 0;
    async function renderizarPagina() {
      const seq = ++seqRender;
      if (st.renderTask) {
        try {
          st.renderTask.cancel();
        } catch (_) {}
      }
      const page = await doc.getPage(st.pagina);
      if (seq !== seqRender || !overlay.isConnected) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const stageWidth = Math.max(
        240,
        Math.min(
          820,
          overlay.querySelector('.pdf-rd-stage-wrap').clientWidth - (overlay.clientWidth <= 850 ? 18 : 48),
        ),
      );
      const scaleFit = stageWidth / baseViewport.width;
      const viewport = page.getViewport({ scale: scaleFit * st.zoom });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = Math.floor(viewport.width) + 'px';
      canvas.style.height = Math.floor(viewport.height) + 'px';
      shell.style.width = Math.floor(viewport.width) + 'px';
      shell.style.height = Math.floor(viewport.height) + 'px';

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      st.renderTask = page.render({ canvasContext: ctx, viewport });
      try {
        await st.renderTask.promise;
      } catch (e) {
        if (e && e.name === 'RenderingCancelledException') return;
        throw e;
      }

      if (seq !== seqRender || !overlay.isConnected) return;
      // Camada de texto selecionável com alinhamento fino por palavra/caractere
      textLayer.innerHTML = '';
      const textContent = await page.getTextContent();
      if (seq !== seqRender || !overlay.isConnected) return;
      const frag = document.createDocumentFragment();
      const spansParaEscala = [];
      textContent.items.forEach((item) => {
        if (!item.str) return;
        const tx = pdfjs.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
        const span = document.createElement('span');
        span.textContent = item.str;
        span.style.left = tx[4].toFixed(1) + 'px';
        span.style.top = (tx[5] - fontHeight * 0.92).toFixed(1) + 'px';
        span.style.fontSize = fontHeight.toFixed(1) + 'px';
        const targetWidth = item.width > 0 ? item.width * viewport.scale : 0;
        frag.appendChild(span);
        if (targetWidth > 0) spansParaEscala.push([span, targetWidth]);
      });
      textLayer.appendChild(frag);
      spansParaEscala.forEach(([span, targetWidth]) => {
        const nat = span.getBoundingClientRect().width;
        if (nat > 0.5) {
          const sx = targetWidth / nat;
          if (sx > 0.25 && sx < 4) span.style.transform = 'scaleX(' + sx.toFixed(4) + ')';
        }
      });

      pageInfo.textContent = st.pagina + ' / ' + totalPaginas;
      zoomLabel.textContent = Math.round(st.zoom * 100) + '%';
      M.registrarLeitura(leitura, st.pagina, totalPaginas);
      ferramentas?.atualizarPagina();
      if (typeof onSalvarEstado === 'function') onSalvarEstado();
      desenharAnotacoes();
    }

    function irParaPagina(n) {
      const alvo = Math.max(1, Math.min(totalPaginas, n));
      if (alvo === st.pagina) return;
      st.pagina = alvo;
      st.notaAbertaId = null;
      st.desenhando = false;
      st.tracoAtual = [];
      apagando = false;
      fecharEditorNota();
      esconderMenuSelecao();
      global.getSelection()?.removeAllRanges();
      annotSvg.innerHTML = '';
      notesLayer.innerHTML = '';
      textLayer.innerHTML = '';
      const contexto = canvas.getContext('2d');
      contexto.save();
      contexto.setTransform(1, 0, 0, 1, 0, 0);
      contexto.clearRect(0, 0, canvas.width, canvas.height);
      contexto.restore();
      renderizarPagina().catch(e => onNotificar?.(e.message, 'erro'));
    }

    // Sele\u00e7\u00e3o de texto (Marca-texto e Sublinhado)
    // Popover flutuante ao selecionar palavra ou trecho no modo "Selecionar"
    const selMenu = document.createElement('div');
    selMenu.className = 'pdf-rd-sel-menu';
    selMenu.hidden = true;
    selMenu.innerHTML =
      '<button type="button" data-sel-act="underline" title="Sublinhar seleção">Sublinhar</button>' +
      '<button type="button" data-sel-act="copy" title="Copiar texto selecionado">Copiar</button>';
    shell.appendChild(selMenu);
    let selPendente = null;

    function esconderMenuSelecao() {
      selMenu.hidden = true;
      selPendente = null;
    }

    function extrairSelecaoNaPagina() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!textLayer.contains(range.commonAncestorContainer)) return null;
      const texto = sel.toString().trim();
      if (!texto) return null;
      const shellRect = shell.getBoundingClientRect();
      if (!shellRect.width || !shellRect.height) return null;
      const rawRects = Array.from(range.getClientRects()).filter((r) => r.width > 1.5 && r.height > 2);
      const rects = rawRects.map((r) => ({
        x: Math.max(0, (r.left - shellRect.left) / shellRect.width),
        y: Math.max(0, (r.top - shellRect.top) / shellRect.height),
        w: Math.min(1, r.width / shellRect.width),
        h: Math.min(1, r.height / shellRect.height),
      }));
      if (!rects.length) return null;
      return { sel, texto, rects, anchor: rawRects[0], shellRect };
    }

    function processarSelecaoTexto() {
      if (st.ferramenta !== 'select' && st.ferramenta !== 'highlight' && st.ferramenta !== 'underline') return;
      const info = extrairSelecaoNaPagina();
      if (!info) { esconderMenuSelecao(); return; }
      if (st.ferramenta === 'highlight' || st.ferramenta === 'underline') {
        esconderMenuSelecao();
        info.sel.removeAllRanges();
        adicionarMarcacao({ tipo: st.ferramenta, cor: st.cor, texto: info.texto.slice(0, 8000), rects: info.rects });
        return;
      }
      // Modo "Selecionar": mantém a palavra/trecho selecionado e mostra ações flutuantes
      selPendente = { texto: info.texto, rects: info.rects };
      const topPx = Math.max(6, info.anchor.top - info.shellRect.top - 40);
      const leftPx = Math.max(8, Math.min(info.shellRect.width - 156, info.anchor.left - info.shellRect.left));
      selMenu.style.top = topPx.toFixed(0) + 'px';
      selMenu.style.left = leftPx.toFixed(0) + 'px';
      selMenu.hidden = false;
    }

    selMenu.addEventListener('mousedown', (ev) => ev.preventDefault());
    selMenu.addEventListener('click', (ev) => {
      const btnAct = ev.target.closest('[data-sel-act]');
      if (!selPendente || !btnAct) return;
      if (btnAct.dataset.selAct === 'underline') {
        adicionarMarcacao({ tipo: 'underline', cor: st.cor, texto: selPendente.texto.slice(0, 8000), rects: selPendente.rects });
        window.getSelection()?.removeAllRanges();
        esconderMenuSelecao();
      } else if (btnAct.dataset.selAct === 'copy') {
        navigator.clipboard?.writeText(selPendente.texto).then(() => onNotificar?.('Trecho copiado.', 'sucesso')).catch(() => {});
        esconderMenuSelecao();
      }
    });

    // Seleção exata por palavra (arrastar ou duplo clique) e soltura mesmo fora do span
    let timerSelecao = 0;
    function agendarSelecaoTexto() {
      clearTimeout(timerSelecao);
      timerSelecao = setTimeout(processarSelecaoTexto, 10);
    }
    textLayer.addEventListener('mousedown', esconderMenuSelecao);
    textLayer.addEventListener('dblclick', agendarSelecaoTexto);
    overlay.addEventListener('pointerup', (ev) => {
      if (ev.target.closest('.pdf-rd-sel-menu')) return;
      if (st.ferramenta === 'select' || st.ferramenta === 'highlight' || st.ferramenta === 'underline') agendarSelecaoTexto();
    });

    // Caneta livre e Nota de margem
    function pontoNormalizado(ev) {
      const r = shell.getBoundingClientRect();
      return [
        Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)),
        Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)),
      ];
    }

    function distPontoSegmento(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function apagarNoPonto(ev) {
      const r = shell.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      const px = ev.clientX - r.left;
      const py = ev.clientY - r.top;
      const raio = 18;
      const idsParaRemover = [];

      for (const ann of material.marcacoes) {
        if (!ann || ann.pagina !== st.pagina) continue;
        let atingiu = false;

        if (ann.tipo === 'ink' && Array.isArray(ann.pontos) && ann.pontos.length) {
          if (ann.pontos.length === 1) {
            atingiu = Math.hypot(px - ann.pontos[0][0] * r.width, py - ann.pontos[0][1] * r.height) <= raio;
          } else {
            for (let i = 0; i < ann.pontos.length - 1; i++) {
              const p1 = ann.pontos[i];
              const p2 = ann.pontos[i + 1];
              if (distPontoSegmento(px, py, p1[0] * r.width, p1[1] * r.height, p2[0] * r.width, p2[1] * r.height) <= raio) {
                atingiu = true;
                break;
              }
            }
          }
        } else if (ann.tipo === 'underline' && Array.isArray(ann.rects)) {
          for (const rc of ann.rects) {
            const x1 = rc.x * r.width;
            const x2 = (rc.x + rc.w) * r.width;
            const yTop = rc.y * r.height;
            const yBot = (rc.y + rc.h) * r.height;
            if (
              distPontoSegmento(px, py, x1, yBot, x2, yBot) <= 16 ||
              (px >= x1 - 6 && px <= x2 + 6 && py >= yTop - 4 && py <= yBot + 10)
            ) {
              atingiu = true;
              break;
            }
          }
        } else if (ann.tipo === 'highlight' && Array.isArray(ann.rects)) {
          for (const rc of ann.rects) {
            const x1 = rc.x * r.width;
            const x2 = (rc.x + rc.w) * r.width;
            const y1 = rc.y * r.height;
            const y2 = (rc.y + rc.h) * r.height;
            if (px >= x1 - 6 && px <= x2 + 6 && py >= y1 - 6 && py <= y2 + 6) {
              atingiu = true;
              break;
            }
          }
        } else if (ann.tipo === 'note') {
          const nx = Math.min(0.92, Math.max(0.03, ann.x || 0.85)) * r.width;
          const ny = Math.min(0.92, Math.max(0.03, ann.y || 0.15)) * r.height;
          if (Math.hypot(px - nx, py - ny) <= 22) atingiu = true;
        }

        if (atingiu) idsParaRemover.push(ann.id);
      }

      if (!idsParaRemover.length) return false;
      const removerSet = new Set(idsParaRemover);
      material.marcacoes = material.marcacoes.filter((a) => a && !removerSet.has(a.id));
      (material.marcacoesRemovidas ||= []).push(...idsParaRemover);
      if (removerSet.has(st.notaAbertaId)) st.notaAbertaId = null;
      material.atualizadoEm = new Date().toISOString();
      registrarEdicao();
      desenharAnotacoes();
      return true;
    }

    let apagando = false;
    interactLayer.addEventListener('pointerdown', (ev) => {
      if (st.ferramenta === 'ink') {
        st.desenhando = true;
        st.tracoAtual = [pontoNormalizado(ev)];
        interactLayer.setPointerCapture(ev.pointerId);
      } else if (st.ferramenta === 'note') {
        const [nx, ny] = pontoNormalizado(ev);
        abrirEditorNota(nx, ny);
      } else if (st.ferramenta === 'eraser') {
        apagando = true;
        interactLayer.setPointerCapture(ev.pointerId);
        apagarNoPonto(ev);
      }
    });
    interactLayer.addEventListener('pointermove', (ev) => {
      if (st.desenhando) {
        st.tracoAtual.push(pontoNormalizado(ev));
        desenharAnotacoes();
      } else if (apagando && st.ferramenta === 'eraser') {
        apagarNoPonto(ev);
      }
    });
    const encerrarInteracao = () => {
      apagando = false;
      if (!st.desenhando) return;
      st.desenhando = false;
      if (st.tracoAtual.length > 1) {
        adicionarMarcacao({ tipo: 'ink', cor: st.cor, pontos: st.tracoAtual });
      }
      st.tracoAtual = [];
    };
    interactLayer.addEventListener('pointerup', encerrarInteracao);
    interactLayer.addEventListener('pointercancel', encerrarInteracao);

    // Fallback da borracha nas marca\u00e7\u00f5es SVG
    annotSvg.addEventListener('click', (ev) => {
      if (st.ferramenta !== 'eraser') return;
      const hit = ev.target.closest('[data-ann-id]');
      if (hit) removerMarcacao(hit.dataset.annId);
    });

    async function gerarBytesAtualizados() {
      const lib = await carregarPdfLib();
      const base = (await M.lerPdfLocal(material.id, { base: true })) || bytes;
      return M.aplicarMarcacoesNoPdf(base, material.marcacoes, lib);
    }

    function registrarEdicao() {
      st.sujo = true;
      falhaLocal = false;
      atualizarBotaoSalvar();
      const rascunho = {
        marcacoes: structuredClone(material.marcacoes),
        removidas: [...(material.marcacoesRemovidas || [])],
      };
      const gravacao = gravaLocal.catch(() => {}).then(async () => {
        const guardado = await M.marcarPendente(material, 'edicao', rascunho);
        pendente = true;
        if (gravaLocal === gravacao) {
          st.sujo = false;
          material.marcacoes = guardado.marcacoes;
          material.marcacoesRemovidas = guardado.removidas;
          if (overlay.isConnected) desenharAnotacoes();
        }
        try { onSalvarEstado?.(); } catch (e) { onNotificar?.(e.message, 'erro'); }
        atualizarBotaoSalvar();
        clearTimeout(autoSaveTimer);
        autoSaveTimer = setTimeout(salvarNoPdfEDrive, 450);
      });
      gravaLocal = gravacao;
      gravacao.catch(e => {
        falhaLocal = true;
        atualizarBotaoSalvar();
        onNotificar?.(e.message, 'erro');
      });
    }

    async function salvarNoPdfEDrive() {
      if (envioAtual) return envioAtual;
      clearTimeout(autoSaveTimer);
      envioAtual = (async () => {
        try {
          await gravaLocal;
          if (!pendente || !navigator.onLine || !M.driveConectado()) return;
          st.salvando = true;
          atualizarBotaoSalvar();
          const enviado = await M.sincronizarMaterial(material, () => onSalvarEstado?.());
          pendente = !!(await M.pendencia(material));
          if (enviado && !pendente) confirmacao = await M.confirmacaoLocal(material);
          if (enviado && pendente) autoSaveTimer = setTimeout(salvarNoPdfEDrive, 450);
        } catch (e) {
          onNotificar?.(e.message || 'O envio ao Drive falhou. Confira o rascunho local.', 'erro');
        } finally {
          st.salvando = false;
          atualizarBotaoSalvar();
        }
      })();
      try { await envioAtual; } finally { envioAtual = null; }
    }

    global.addEventListener('online', salvarNoPdfEDrive);

    function protegerSaida(e) {
      if (st.sujo || st.salvando || ferramentas?.temTempo()) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    global.addEventListener('beforeunload', protegerSaida);
    function fecharAtual() {
      if (document.fullscreenElement === overlay) {
        try { document.exitFullscreen?.(); } catch (_) {}
      }
      overlay.classList.remove('pdf-rd-fullscreen');
      global.removeEventListener('beforeunload', protegerSaida);
      global.removeEventListener('online', salvarNoPdfEDrive);
      clearTimeout(autoSaveTimer);
      document.removeEventListener('fullscreenchange', sincronizarPainelTelaCheia);
      clearTimeout(fsHideTimer);
      fecharEditorNota();
      observer.disconnect();
      if (thumbObserver) thumbObserver.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      if (overlay.isConnected) overlay.remove();
      document.body.classList.remove('pdf-reader-open');
      fundoInerte.forEach(({ el, inert, ariaHidden }) => {
        el.inert = inert;
        if (ariaHidden === null) el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', ariaHidden);
      });
      if (elementoAnterior && elementoAnterior.isConnected) {
        try { elementoAnterior.focus({ preventScroll: true }); } catch (_) {}
      }
      seqRender++;
      ferramentas?.fechar();
      overlayAtual = null;
      try {
        doc.destroy();
      } catch (_) {}
    }

    function focaveisNoLeitor() {
      return Array.from(
        overlay.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((el) => !el.hidden && el.offsetParent !== null);
    }

    function onKeyDown(e) {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Tab') {
        const lista = focaveisNoLeitor();
        if (!lista.length) return;
        const primeiro = lista[0];
        const ultimo = lista[lista.length - 1];
        if (!overlay.contains(document.activeElement)) {
          e.preventDefault();
          primeiro.focus({ preventScroll: true });
          return;
        }
        if (e.shiftKey && document.activeElement === primeiro) {
          e.preventDefault();
          ultimo.focus({ preventScroll: true });
          return;
        }
        if (!e.shiftKey && document.activeElement === ultimo) {
          e.preventDefault();
          primeiro.focus({ preventScroll: true });
          return;
        }
        return;
      }
      if (e.key === 'Escape') {
        if (noteComposerEl) {
          e.preventDefault();
          fecharEditorNota();
          return;
        }
        if (overlay.classList.contains('pdf-rd-fullscreen') && document.fullscreenElement !== overlay) {
          e.preventDefault();
          overlay.classList.remove('pdf-rd-fullscreen');
          overlay.dispatchEvent(new CustomEvent('pdf-rd-fullscreen-change'));
          return;
        }
        e.preventDefault();
        fecharComConfirmacao();
      } else if (e.key === 'ArrowRight' && !e.target.closest('input,textarea')) irParaPagina(st.pagina + 1);
      else if (e.key === 'ArrowLeft' && !e.target.closest('input,textarea')) irParaPagina(st.pagina - 1);
    }
    document.addEventListener('keydown', onKeyDown);

    const confirmarModal = (opts) =>
      global.EstudoDialogo?.confirmar
        ? global.EstudoDialogo.confirmar(opts)
        : Promise.resolve(confirm(opts.texto));

    let confirmandoSaida = false;
    async function fecharComConfirmacao(finalizando) {
      if (confirmandoSaida) return;
      confirmandoSaida = true;
      try {
        if (finalizando !== true && ferramentas?.temTempo()) {
          const ok = await confirmarModal({
            titulo: 'Sair sem registrar o tempo?',
            texto: 'Seu cronômetro ainda tem tempo acumulado. Use "Finalizar estudo" para registrar a sessão ou confirme para descartar este tempo.',
            acao: 'Sair sem registrar',
            cancelar: 'Continuar lendo',
            perigo: true,
          });
          if (!ok) return;
        }
        await gravaLocal.catch(() => {});
        if (st.sujo) return;
        if (pendente) void salvarNoPdfEDrive();
        fecharAtual();
      } finally {
        confirmandoSaida = false;
      }
    }

    // Bind controls
    overlay.querySelector('[data-rd-fechar]').onclick = fecharComConfirmacao;
    overlay.querySelector('[data-rd-prev]').onclick = () => irParaPagina(st.pagina - 1);
    overlay.querySelector('[data-rd-next]').onclick = () => irParaPagina(st.pagina + 1);
    const btnMobileMore = overlay.querySelector('[data-rd-mobile-more]');
    if (btnMobileMore) {
      btnMobileMore.onclick = () => {
        const aberto = overlay.classList.toggle('is-mobile-more-open');
        btnMobileMore.setAttribute('aria-expanded', String(aberto));
        btnMobileMore.textContent = aberto ? 'Menos \u25b4' : 'Mais \u25be';
      };
    }
    overlay.querySelector('[data-rd-salvar]').onclick = async () => {
      if (falhaLocal) registrarEdicao();
      if (pendente && !M.driveConectado() && autorizarDrive && navigator.onLine) {
        try {
          const token = await autorizarDrive();
          const pasta = await M.criarClienteDrive(token).garantirPasta();
          M.definirSessaoDrive(token, pasta);
        } catch (e) { onNotificar?.(e.message, 'erro'); }
      }
      await salvarNoPdfEDrive();
    };
    overlay.querySelector('[data-rd-baixar]').onclick = async () => {
      try {
        const editado = await gerarBytesAtualizados();
        const blob = new Blob([editado], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = material.nome.endsWith('.pdf') ? material.nome : material.nome + '.pdf';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      } catch (e) {
        if (onNotificar) onNotificar(e.message || 'N\u00e3o foi poss\u00edvel exportar o PDF.', 'erro');
      }
    };
    overlay.querySelector('[data-rd-notebooklm]').onclick = async () => {
      if (typeof onEnviarNotebook !== 'function') return;
      try {
        await gravaLocal;
        if (st.sujo) return;
        const editado = await gerarBytesAtualizados();
        const nome = material.nome.endsWith('.pdf') ? material.nome : material.nome + '.pdf';
        const file = new File([editado], nome, { type: 'application/pdf' });
        if (document.fullscreenElement === overlay) await document.exitFullscreen();
        await onEnviarNotebook(file);
      } catch (e) {
        if (onNotificar)
          onNotificar(e.message || 'N\u00e3o foi poss\u00edvel preparar o PDF para o NotebookLM.', 'erro');
      }
    };
    overlay.querySelectorAll('[data-rd-tool]').forEach((btn) => {
      btn.onclick = () => {
        st.ferramenta = btn.dataset.rdTool;
        atualizarFerramentas();
      };
    });
    overlay.querySelectorAll('[data-rd-cor]').forEach((btn) => {
      btn.onclick = () => {
        st.cor = btn.dataset.rdCor;
        atualizarFerramentas();
      };
    });
    overlay.querySelector('[data-rd-undo]').onclick = () => {
      for (let i = material.marcacoes.length - 1; i >= 0; i--) {
        if (material.marcacoes[i] && material.marcacoes[i].pagina === st.pagina) {
          removerMarcacao(material.marcacoes[i].id);
          break;
        }
      }
    };
    overlay.querySelector('[data-rd-zoom-out]').onclick = () => {
      st.zoom = Math.max(0.6, +(st.zoom - 0.15).toFixed(2));
      renderizarPagina();
    };
    overlay.querySelector('[data-rd-zoom-in]').onclick = () => {
      st.zoom = Math.min(2.2, +(st.zoom + 0.15).toFixed(2));
      renderizarPagina();
    };
    const btnTogglePanel = overlay.querySelector('[data-rd-toggle-panel]');
    const fsEdge = overlay.querySelector('[data-rd-fs-edge]');
    let fsHideTimer = 0;
    const emTelaCheiaAgora = () => document.fullscreenElement === overlay || overlay.classList.contains('pdf-rd-fullscreen') || overlay.classList.contains('is-fullscreen');
    function definirPainelPeek(visivel) {
      clearTimeout(fsHideTimer);
      overlay.classList.toggle('is-fs-side-peek', !!visivel);
      if (emTelaCheiaAgora() && btnTogglePanel) {
        btnTogglePanel.setAttribute('aria-pressed', String(!!visivel));
      }
    }
    function agendarEsconderPeek() {
      clearTimeout(fsHideTimer);
      fsHideTimer = setTimeout(() => {
        if (emTelaCheiaAgora()) definirPainelPeek(false);
      }, 220);
    }
    if (fsEdge) {
      fsEdge.addEventListener('mouseenter', () => {
        if (emTelaCheiaAgora()) definirPainelPeek(true);
      });
    }
    side.addEventListener('mouseenter', () => {
      if (emTelaCheiaAgora()) clearTimeout(fsHideTimer);
    });
    side.addEventListener('mouseleave', () => {
      if (emTelaCheiaAgora()) agendarEsconderPeek();
    });
    const sincronizarPainelTelaCheia = () => {
      clearTimeout(fsHideTimer);
      if (emTelaCheiaAgora()) {
        overlay.classList.remove('is-fs-side-peek');
        side.hidden = false;
        if (btnTogglePanel) btnTogglePanel.setAttribute('aria-pressed', 'false');
      } else {
        overlay.classList.remove('is-fs-side-peek');
        side.hidden = !st.painelAberto;
        if (btnTogglePanel) btnTogglePanel.setAttribute('aria-pressed', String(st.painelAberto));
      }
    };
    document.addEventListener('fullscreenchange', sincronizarPainelTelaCheia);
    overlay.addEventListener('pdf-rd-fullscreen-change', sincronizarPainelTelaCheia);

    function definirPainelAberto(aberto) {
      if (emTelaCheiaAgora()) {
        definirPainelPeek(!!aberto);
        return;
      }
      st.painelAberto = !!aberto;
      side.hidden = !st.painelAberto;
      if (btnTogglePanel) btnTogglePanel.setAttribute('aria-pressed', String(st.painelAberto));
      renderizarPagina();
    }
    if (btnTogglePanel) {
      btnTogglePanel.onclick = () => {
        if (emTelaCheiaAgora()) definirPainelPeek(!overlay.classList.contains('is-fs-side-peek'));
        else definirPainelAberto(!st.painelAberto);
      };
    }
    const btnHidePanel = overlay.querySelector('[data-rd-hide-panel]');
    if (btnHidePanel) btnHidePanel.onclick = () => definirPainelAberto(false);

    side.hidden = !st.painelAberto;
    overlay.querySelector('[data-rd-toggle-panel]').setAttribute('aria-pressed', String(st.painelAberto));
    const observer = new ResizeObserver(() => {
      if (overlay.isConnected && largura !== overlay.clientWidth) {
        largura = overlay.clientWidth;
        renderizarPagina().catch((e) => onNotificar?.(e.message, 'erro'));
      }
    });
    let largura = overlay.clientWidth;
    observer.observe(overlay);
    const ferramentas = global.Biblioteca?.leitor({
      overlay,
      doc,
      material,
      st,
      irParaPagina,
      renderizarPagina,
      fecharComConfirmacao,
      opcoes,
      bytes,
    });
    atualizarFerramentas();
    atualizarBotaoSalvar();
    carregarSumarioLateral();
    await renderizarPagina();
    if (pendente) void salvarNoPdfEDrive();
    } finally {
      abrindoPdf = false;
    }
  }

  global.GabariteiPdfReader = { abrir, carregarPdfJs, carregarPdfLib };
})(typeof window === 'undefined' ? globalThis : window);

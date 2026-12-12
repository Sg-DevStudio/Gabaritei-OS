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
    if (overlayAtual) return;

    let bytes = await M.lerPdfLocal(material.id, { base: true });
    if (!bytes && material.driveFileId && M.driveConectado()) {
      try {
        if (onNotificar) onNotificar('Baixando PDF do Google Drive\u2026');
        const cliente = M.criarClienteDrive(M.obterSessaoDrive().token);
        bytes = await cliente.baixarPdf(material.driveOriginalId || material.driveFileId);
        if (material.hash && (await M.assinaturaPdf(bytes)) !== material.hash)
          throw Error('O original mudou no Drive. Importe como nova versão.');
        await M.salvarPdfLocal(material.id, bytes, { comoBase: true });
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
          bytes = await cliente.baixarPdf(material.driveOriginalId || material.driveFileId);
          if (material.hash && (await M.assinaturaPdf(bytes)) !== material.hash)
            throw Error('O original mudou no Drive. Importe como nova versão.');
          await M.salvarPdfLocal(material.id, bytes, { comoBase: true });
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
    let pendente = !!(await M.pendencia(material));
    let localConfirmado = '';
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
        <div class="pdf-rd-top-right">
          <div class="pdf-rd-pager">
            <button type="button" class="pdf-rd-icon-btn" data-rd-prev aria-label="P\u00e1gina anterior">\u2039</button>
            <span class="pdf-rd-page-label mono" data-rd-page-info>${st.pagina} / ${totalPaginas}</span>
            <button type="button" class="pdf-rd-icon-btn" data-rd-next aria-label="Pr\u00f3xima p\u00e1gina">\u203a</button>
          </div>
          <button type="button" class="pdf-rd-btn" data-rd-baixar title="Baixar c\u00f3pia do PDF com marca\u00e7\u00f5es">Baixar PDF</button>
          <button type="button" class="pdf-rd-btn pdf-rd-btn-save" data-rd-salvar></button>
        </div>
      </header>
      <div class="pdf-rd-toolbar">
        <div class="pdf-rd-tools">
          <button type="button" class="pdf-rd-tool" data-rd-tool="select" aria-pressed="false" title="Selecionar palavra ou trecho para copiar ou marcar">Selecionar</button>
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
        <div class="pdf-rd-zoom">
          <button type="button" class="pdf-rd-icon-btn" data-rd-zoom-out aria-label="Diminuir zoom">\u2212</button>
          <span class="mono" data-rd-zoom-label>100%</span>
          <button type="button" class="pdf-rd-icon-btn" data-rd-zoom-in aria-label="Aumentar zoom">+</button>
          <button type="button" class="pdf-rd-tool" data-rd-toggle-panel aria-pressed="true">Marca\u00e7\u00f5es e notas</button>
        </div>
      </div>
      <div class="pdf-rd-body">
        <div class="pdf-rd-stage-wrap">
          <div class="pdf-rd-page-shell" data-rd-shell>
            <canvas class="pdf-rd-canvas" data-rd-canvas></canvas>
            <div class="pdf-rd-text-layer" data-rd-text></div>
            <svg class="pdf-rd-annot-svg" data-rd-svg viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg>
            <div class="pdf-rd-notes-layer" data-rd-notes></div>
            <div class="pdf-rd-interact-layer" data-rd-interact></div>
          </div>
        </div>
        <aside class="pdf-rd-side" data-rd-side>
          <div class="pdf-rd-side-head">
            <strong>Marca\u00e7\u00f5es e notas</strong>
            <button type="button" class="pdf-rd-btn pdf-rd-btn-nlm" data-rd-notebooklm title="Enviar este PDF ao NotebookLM">
              <img src="assets/ferramentas/logo-notebooklm.svg" width="16" height="16" alt="">
              <span>NotebookLM</span>
            </button>
          </div>
          <div class="pdf-rd-side-list" data-rd-side-list></div>
        </aside>
      </div>
    `;

    document.body.appendChild(overlay);
    overlayAtual = overlay;
    document.body.classList.add('pdf-reader-open');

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

    function atualizarBotaoSalvar() {
      if (st.salvando) {
        saveBtn.textContent = 'Salvando PDF\u2026';
        saveBtn.disabled = true;
        return;
      }
      saveBtn.disabled = false;
      if (st.sujo) {
        saveBtn.textContent = 'Salvar marca\u00e7\u00f5es no PDF';
        saveBtn.classList.add('is-dirty');
      } else if (pendente) {
        saveBtn.textContent = 'Pendente · Tentar sincronizar';
      } else if (material.driveFileId && M.driveConectado()) {
        saveBtn.textContent = 'Salvo no Google Drive';
        saveBtn.classList.remove('is-dirty');
      } else {
        saveBtn.textContent = 'Salvo localmente';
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
      interactLayer.style.pointerEvents = st.ferramenta === 'ink' || st.ferramenta === 'note' ? 'auto' : 'none';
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
      st.sujo = true;
      atualizarBotaoSalvar();
      desenharAnotacoes();
    }

    function removerMarcacao(id) {
      const antes = material.marcacoes.length;
      material.marcacoes = material.marcacoes.filter((a) => a && a.id !== id);
      if (material.marcacoes.length !== antes) {
        (material.marcacoesRemovidas ||= []).push(id);
        st.sujo = true;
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
      esconderMenuSelecao();
      renderizarPagina();
    }

    // Sele\u00e7\u00e3o de texto (Marca-texto e Sublinhado)
    // Popover flutuante ao selecionar palavra ou trecho no modo "Selecionar"
    const selMenu = document.createElement('div');
    selMenu.className = 'pdf-rd-sel-menu';
    selMenu.hidden = true;
    selMenu.innerHTML =
      CORES.map((c) => '<button type="button" class="pdf-rd-sel-cor" data-sel-hl="' + c.hex + '" style="background:' + c.hex + '" title="Marcar (' + c.nome + ')" aria-label="Marcar ' + c.nome + '"></button>').join('') +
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
      const topPx = Math.max(6, info.anchor.top - info.shellRect.top - 42);
      const leftPx = Math.max(8, Math.min(info.shellRect.width - 230, info.anchor.left - info.shellRect.left));
      selMenu.style.top = topPx.toFixed(0) + 'px';
      selMenu.style.left = leftPx.toFixed(0) + 'px';
      selMenu.hidden = false;
    }

    selMenu.addEventListener('mousedown', (ev) => ev.preventDefault());
    selMenu.addEventListener('click', (ev) => {
      const btnCor = ev.target.closest('[data-sel-hl]');
      const btnAct = ev.target.closest('[data-sel-act]');
      if (!selPendente) return;
      if (btnCor) {
        adicionarMarcacao({ tipo: 'highlight', cor: btnCor.dataset.selHl, texto: selPendente.texto.slice(0, 8000), rects: selPendente.rects });
        window.getSelection()?.removeAllRanges();
        esconderMenuSelecao();
      } else if (btnAct?.dataset.selAct === 'underline') {
        adicionarMarcacao({ tipo: 'underline', cor: st.cor, texto: selPendente.texto.slice(0, 8000), rects: selPendente.rects });
        window.getSelection()?.removeAllRanges();
        esconderMenuSelecao();
      } else if (btnAct?.dataset.selAct === 'copy') {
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

    interactLayer.addEventListener('pointerdown', (ev) => {
      if (st.ferramenta === 'ink') {
        st.desenhando = true;
        st.tracoAtual = [pontoNormalizado(ev)];
        interactLayer.setPointerCapture(ev.pointerId);
      } else if (st.ferramenta === 'note') {
        const [nx, ny] = pontoNormalizado(ev);
        const textoNota = window.prompt('Digite sua nota para a p\u00e1gina ' + st.pagina + ':');
        if (textoNota && textoNota.trim()) {
          const id = M.novoId('ann');
          st.notaAbertaId = id;
          adicionarMarcacao({
            id,
            tipo: 'note',
            cor: '#FACC15',
            x: nx,
            y: ny,
            nota: textoNota.trim().slice(0, 600),
          });
        }
      }
    });
    interactLayer.addEventListener('pointermove', (ev) => {
      if (!st.desenhando) return;
      st.tracoAtual.push(pontoNormalizado(ev));
      desenharAnotacoes();
    });
    interactLayer.addEventListener('pointerup', () => {
      if (!st.desenhando) return;
      st.desenhando = false;
      if (st.tracoAtual.length > 1) {
        adicionarMarcacao({ tipo: 'ink', cor: st.cor, pontos: st.tracoAtual });
      }
      st.tracoAtual = [];
    });

    // Borracha nas marca\u00e7\u00f5es SVG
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

    async function salvarNoPdfEDrive() {
      if (st.salvando) return;
      const revisao = JSON.stringify(material.marcacoes);
      st.salvando = true;
      atualizarBotaoSalvar();
      try {
        const editado = await gerarBytesAtualizados();
        await M.salvarPdfLocal(material.id, editado, { comoBase: false });
        material.tamanhoBytes = editado.length;

        pendente = !!(material.driveFileId || M.driveConectado());
        if (pendente) await M.marcarPendente(material, 'edicao');
        material.atualizadoEm = new Date().toISOString();
        onSalvarEstado?.();
        localConfirmado = revisao;
        if (M.driveConectado() && navigator.onLine) {
          await M.sincronizarMaterial(material, () => onSalvarEstado?.());
          pendente = !!(await M.pendencia(material));
        }
        onNotificar?.(
          !material.driveFileId && !pendente
            ? 'PDF salvo somente neste navegador.'
            : pendente
              ? 'Salvo neste navegador. Sincronização pendente.'
              : 'PDF anotado salvo no Drive. Original preservado.',
          'sucesso',
        );
        if (revisao !== JSON.stringify(material.marcacoes)) return;
        st.sujo = false;
        material.atualizadoEm = new Date().toISOString();
        if (typeof onSalvarEstado === 'function') onSalvarEstado();
      } catch (e) {
        if (onNotificar)
          onNotificar(e.message || 'N\u00e3o foi poss\u00edvel salvar as marca\u00e7\u00f5es no PDF.', 'erro');
      } finally {
        st.salvando = false;
        atualizarBotaoSalvar();
      }
    }

    function protegerSaida(e) {
      if (st.sujo || st.salvando || ferramentas?.temTempo()) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    global.addEventListener('beforeunload', protegerSaida);
    function fecharAtual() {
      global.removeEventListener('beforeunload', protegerSaida);
      observer.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      if (overlay.isConnected) overlay.remove();
      document.body.classList.remove('pdf-reader-open');
      seqRender++;
      ferramentas?.fechar();
      overlayAtual = null;
      try {
        doc.destroy();
      } catch (_) {}
    }

    function onKeyDown(e) {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        fecharComConfirmacao();
      } else if (e.key === 'ArrowRight' && !e.target.closest('input,textarea')) irParaPagina(st.pagina + 1);
      else if (e.key === 'ArrowLeft' && !e.target.closest('input,textarea')) irParaPagina(st.pagina - 1);
    }
    document.addEventListener('keydown', onKeyDown);

    async function fecharComConfirmacao(finalizando) {
      if (
        finalizando !== true &&
        ferramentas?.temTempo() &&
        !confirm('Sair sem registrar o tempo? Use Finalizar estudo para registrar.')
      )
        return;
      if (st.salvando) return;
      if (st.sujo) await salvarNoPdfEDrive();
      if (st.salvando) return;
      if (
        st.sujo &&
        (localConfirmado !== JSON.stringify(material.marcacoes) ||
          !confirm(
            'O Drive não confirmou o envio. A cópia deste navegador foi salva. Fechar e manter a sincronização pendente?',
          ))
      )
        return;

      fecharAtual();
    }

    // Bind controls
    overlay.querySelector('[data-rd-fechar]').onclick = fecharComConfirmacao;
    overlay.querySelector('[data-rd-prev]').onclick = () => irParaPagina(st.pagina - 1);
    overlay.querySelector('[data-rd-next]').onclick = () => irParaPagina(st.pagina + 1);
    overlay.querySelector('[data-rd-salvar]').onclick = salvarNoPdfEDrive;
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
        if (st.salvando) return;
        if (st.sujo) await salvarNoPdfEDrive();
        if (st.sujo) return;
        const editado = await gerarBytesAtualizados();
        const nome = material.nome.endsWith('.pdf') ? material.nome : material.nome + '.pdf';
        if (ferramentas?.temTempo() && !confirm('Sair sem registrar tempo e abrir o NotebookLM?')) return;
        const file = new File([editado], nome, { type: 'application/pdf' });
        fecharAtual();
        onEnviarNotebook(file);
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
    overlay.querySelector('[data-rd-toggle-panel]').onclick = (e) => {
      st.painelAberto = !st.painelAberto;
      side.hidden = !st.painelAberto;
      e.currentTarget.setAttribute('aria-pressed', String(st.painelAberto));
      renderizarPagina();
    };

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
    await renderizarPagina();
  }

  global.GabariteiPdfReader = { abrir, carregarPdfJs, carregarPdfLib };
})(typeof window === 'undefined' ? globalThis : window);

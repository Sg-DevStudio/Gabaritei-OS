(function () {
  'use strict';
  const R = window.Redacoes;
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let atual = null,
    pdfPromise = null;
  const confirmar = (texto, acao, titulo) =>
    window.EstudoDialogo.confirmar({
      texto,
      acao: acao || 'Continuar',
      titulo: titulo || 'Sua redação',
      perigo: acao === 'Mover para a lixeira',
    });
  const CHAVE_CORRETOR = 'gabaritei.redacoes.corretor';
  const nova = () => ({
    id: '',
    tema: '',
    banca: '',
    proposta: '',
    criterios: '',
    texto: '',
    avaliacao: null,
    criadoEm: '',
    atualizadoEm: '',
    corrigidaEm: '',
    corretor: '',
    openbotRequestId: '',
    excluidoEm: '',
  });
  function sessao(uid) {
    if (!atual || atual.uid !== uid) {
      if (atual && typeof atual.unsubFila === 'function') {
        try { atual.unsubFila(); } catch (_) {}
      }
      atual = {
        uid,
        redacao: null,
        lista: [],
        fila: {},
        unsubFila: null,
        carregada: false,
        ocupado: false,
        sujo: false,
        mensagem: '',
        erro: false,
        filtro: 'ativos',
        arquivo: null,
        janela: '',
        modoCorretor: '',
      };
    }
    return atual;
  }
  function formatarDataCurta(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function estimarLinhas(palavras) {
    return palavras > 0 ? Math.max(1, Math.round(palavras / 11)) : 0;
  }
  function render() {
    return `<section class="sr343" id="redacoes">
      <div class="row top"><h1>Redações</h1><div class="start">
        <button type="button" class="soft" id="red-ia-btn"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 2v6m-3-3h6"/></svg><span id="red-ia-label">Ajustar IA</span></button>
        <button type="button" class="btn" id="red-nova"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>Nova redação</button>
      </div></div>
      <div class="qia-status" role="status" aria-live="polite" hidden></div>
    <div class="panel kpis" id="red-resumo"></div>
    <div class="split writing">
      <aside class="panel library" id="red-biblioteca">
        <div class="row">
          <h2>Minhas redações</h2>
          <div class="tabs" role="tablist" aria-label="Filtrar redações">
            <button type="button" role="tab" class="red-seg-btn is-ativo" data-red-filtro="ativos" aria-selected="true">Ativas (0)</button>
            <button type="button" role="tab" class="red-seg-btn" data-red-filtro="lixeira" aria-selected="false">Lixeira (0)</button>
          </div>
        </div>
        <div id="red-lista" class="items"><p class="sub">Carregando suas redações…</p></div>
        <div class="row rule pad">
          <span></span>
          <button type="button" class="text red-sobre" data-red-abrir="sobre">Privacidade e cota</button>
        </div>
      </aside>
        <section class="panel review" id="review"><div class="empty-review"><h2>Minhas redações</h2><p>Selecione uma redação ou comece um novo texto.</p></div></section>
        <section class="panel red-editor redacoes" id="red-editor" hidden>
        <div class="red-etapas" id="red-etapas" aria-label="Etapas da redação">
          <span class="red-etapa" data-red-etapa="1"><span class="red-etapa-num">1</span>Tema e critérios</span>
          <span class="red-etapa" data-red-etapa="2"><span class="red-etapa-num">2</span>Seu texto</span>
          <span class="red-etapa" data-red-etapa="3"><span class="red-etapa-num">3</span>Correção</span>
        </div>
        <form id="red-form" novalidate>
          <div class="red-campo-linha">
            <label class="red-campo-tema">Tema da redação
              <input name="tema" maxlength="240" required placeholder="Ex.: Tecnologia e qualidade dos serviços públicos">
            </label>
            <button type="button" class="botao-quieto red-btn-criterios" data-red-abrir="contexto">Definir proposta e critérios</button>
          </div>
          <div class="red-criterios-barra" id="red-criterios-resumo">Opcional · personalize banca, proposta e critérios do edital.</div>
          <dialog class="estudo-dialogo red-dialogo" id="red-contexto-dialog" aria-labelledby="red-contexto-titulo">
            <div class="red-dialogo-topo"><h2 id="red-contexto-titulo">Proposta e critérios da prova</h2><button type="button" class="botao-quieto" data-red-fechar>Fechar</button></div>
            <label>Banca ou concurso<input name="banca" maxlength="120" placeholder="Opcional · identificação da sua prova"></label>
            <label>Proposta e textos de apoio<textarea name="proposta" maxlength="6000" rows="4" placeholder="Cole o comando da redação e o contexto necessário."></textarea></label>
            <label>Critérios do edital<textarea name="criterios" maxlength="6000" rows="4" placeholder="Cole os critérios que você quer considerar na avaliação."></textarea></label>
            <p class="sub">O parecer considera os critérios que você informar. Sem uma rubrica específica, usamos critérios gerais de escrita.</p>
            <div class="estudo-dialogo-acoes"><button type="button" class="botao" data-red-fechar>Usar estes critérios</button></div>
          </dialog>
          <div class="red-entrada">
            <div class="red-entrada-botoes">
              <button type="button" class="botao-quieto red-arquivo-botao" data-red-abrir="importar"><span aria-hidden="true">↥</span> Enviar foto ou PDF</button>
              <button type="button" class="botao-quieto" id="red-digitar">Escrever ou colar texto</button>
            </div>
            <span class="red-entrada-dica">JPG, PNG, WebP ou PDF · até 5 págs e 10 MB</span>
          </div>
          <dialog class="estudo-dialogo red-dialogo" id="red-importar-dialog" aria-labelledby="red-importar-titulo">
            <div class="red-dialogo-topo"><h2 id="red-importar-titulo">Envie sua redação</h2><button type="button" class="botao-quieto" data-red-fechar>Voltar</button></div>
            <p class="sub">Uma foto nítida (JPG, PNG ou WebP) ou PDF de até 5 páginas e 10 MB. A transcrição vai para o editor para você conferir antes de corrigir.</p>
            <label>PDF ou foto da redação<input type="file" name="arquivo" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"></label>
            <p class="sub" id="red-arquivo-info">Nenhum arquivo selecionado.</p>
            <button type="button" class="botao-quieto" id="red-transcrever" disabled>Transcrever arquivo</button>
            <p class="sub">O arquivo será processado para transcrição e não fica salvo no Gabaritei. Confira o texto antes de corrigir.</p>
            <p id="red-importar-status" class="red-modal-status" aria-live="polite"></p>
          </dialog>
          <div class="red-folha">
            <div class="red-folha-topo">
              <label for="red-texto">Folha de redação</label>
              <span id="red-contagem" class="red-mono" aria-live="polite">0 palavras · 0 linhas</span>
            </div>
            <textarea id="red-texto" name="texto" maxlength="16000" rows="8" placeholder="Comece sua redação aqui…" spellcheck="true"></textarea>
            <div class="red-folha-rodape">
              <span>Seu texto original fica preservado integralmente após a correção.</span>
              <span id="red-estado-salvo" class="red-mono">Rascunho</span>
            </div>
          </div>
          <div class="red-editor-acoes">
            <button type="button" class="botao-quieto" data-red-salvar>Salvar rascunho</button>
            <div class="red-editor-acoes-dir">
              <button type="button" class="botao-quieto" id="red-ver-parecer" hidden>Ver correção</button>
              <button type="submit" class="botao" id="red-corrigir">Corrigir redação</button>
            </div>
          </div>
        </form>
      </section>

    </div>
    <dialog class="estudo-dialogo red-dialogo red-escolha" id="red-entrada-dialog" aria-labelledby="red-entrada-titulo">
      <div class="red-dialogo-topo">
        <div>
          <h2 id="red-entrada-titulo">Como você quer começar?</h2>
          <p class="sub">Escolha como trazer sua redação. Você poderá conferir e editar o texto antes de corrigir.</p>
        </div>
        <button type="button" class="red-fechar-x" data-red-fechar aria-label="Fechar">×</button>
      </div>
      <div class="red-escolha-opcoes">
        <button type="button" data-red-fonte="arquivo"><span class="red-escolha-ic" aria-hidden="true">↥</span><strong>Enviar foto ou PDF</strong><small>Transcreva uma folha manuscrita ou PDF para revisar no editor</small></button>
        <button type="button" data-red-fonte="texto"><span class="red-escolha-ic" aria-hidden="true">✎</span><strong>Escrever no editor</strong><small>Digite ou cole seu texto direto na folha de redação</small></button>
      </div>
      <div class="red-escolha-rodape"><button type="button" class="botao-quieto" data-red-fechar>Agora não</button></div>
    </dialog>
    <dialog class="estudo-dialogo red-dialogo" id="red-sobre-dialog" aria-labelledby="red-sobre-titulo">
      <div class="red-dialogo-topo"><h2 id="red-sobre-titulo">Privacidade e cota</h2><button type="button" class="red-fechar-x" data-red-fechar aria-label="Fechar">×</button></div>
      <p>Transcrição e correção usam a IA gratuita configurada na sua conta (Google Gemini, Groq ou OpenRouter :free). Na cota gratuita, alguns provedores podem registrar prompts conforme seus termos. Evite dados pessoais. O arquivo original não é salvo; o texto e o parecer ficam privados na sua conta.</p>
      <p>A avaliação é formativa e não equivale à nota oficial da banca. Questões e redações compartilham as chaves configuradas.</p>
      <div class="estudo-dialogo-acoes"><button type="button" class="botao-quieto" id="red-sobre-ia">Ajustar minha IA</button><button type="button" class="botao" data-red-fechar>Entendi</button></div>
    </dialog>
    <dialog class="estudo-dialogo red-dialogo" id="red-corretor-dialog" aria-labelledby="red-corretor-titulo">
      <div class="red-dialogo-topo"><h2 id="red-corretor-titulo">Corretor de redações</h2><button type="button" class="red-fechar-x" data-red-fechar aria-label="Fechar">×</button></div>
      <p class="sub">Escolha quem corrige quando você clicar explicitamente para enviar sua redação.</p>
      <div class="red-corretor-opcoes">
        <label class="red-corretor-opt">
          <input type="radio" name="red-corretor-modo" value="openbot">
          <div><strong>OpenBot · Papiro (automático)</strong><small>Corrige pela proposta e critérios, com pontos fortes/fracos e reescritas na mesma redação. A fila é verificada a cada poucos minutos.</small></div>
        </label>
        <label class="red-corretor-opt">
          <input type="radio" name="red-corretor-modo" value="pessoal">
          <div><strong>IA pessoal gratuita</strong><small>Usa a chave gratuita configurada na sua conta (Gemini, Groq ou OpenRouter :free) na hora.</small></div>
        </label>
      </div>
      <div class="estudo-dialogo-acoes">
        <button type="button" class="botao-quieto" id="red-corretor-config-ia">Configurar IA pessoal</button>
        <button type="button" class="botao" id="red-corretor-salvar">Usar selecionado</button>
      </div>
    </dialog>
    <dialog class="estudo-dialogo red-dialogo red-resultado" id="red-resultado-dialog" aria-labelledby="red-resultado-titulo">
      <section class="red-parecer" id="red-parecer" hidden></section>
    </dialog>
  </section>`;
  }
  function mount(root, ctx) {
    const uid = (ctx.usuario() && ctx.usuario().uid) || '',
      s = sessao(uid);
    s.root = root;
    const ativo = () => atual === s && s.root === root && root.isConnected && ((ctx.usuario() && ctx.usuario().uid) || '') === uid;
    const form = root.querySelector('#red-form'),
      status = root.querySelector('.qia-status');
    const podeOpenBot = () => !!(uid && window.FirebaseSync && typeof window.FirebaseSync.podeUsarOpenBotRedacoes === 'function' && window.FirebaseSync.podeUsarOpenBotRedacoes());
    const usarOpenBot = () => {
      if (!podeOpenBot()) return false;
      if (!s.modoCorretor) {
        try {
          const salvo = localStorage.getItem(CHAVE_CORRETOR);
          s.modoCorretor = salvo === 'pessoal' ? 'pessoal' : 'openbot';
        } catch (_) {
          s.modoCorretor = 'openbot';
        }
      }
      return s.modoCorretor === 'openbot';
    };
    const jobDe = (r) => (r && r.id && s.fila && s.fila[r.id]) || null;
    const estadoRedacao = (r) => {
      if (!r) return { code: 's0', label: 'Rascunho', job: null };
      if (r.avaliacao) return { code: 's3', label: 'Corrigida', job: jobDe(r) };
      const job = jobDe(r);
      if (job && job.status === 'queued') return { code: 's1', label: 'Na fila', job };
      if (job && job.status === 'processing') return { code: 's2', label: 'Em correção', job };
      if (job && job.status === 'failed') return { code: 's4', label: 'Falha no envio', job };
      return { code: 's0', label: 'Rascunho', job };
    };
    function abrirJanela(nome) {
      if (!ativo()) return;
      root.querySelectorAll('dialog[open]').forEach((d) => d.close());
      if (nome === 'resultado' && s.redacao && (s.redacao.avaliacao || ['s1', 's2', 's4'].includes(estadoRedacao(s.redacao).code))) {
        const review = root.querySelector('#review');
        root.classList.add('reading');
        review.replaceChildren(root.querySelector('#red-parecer'));
        review.hidden = false;
        root.querySelector('#red-editor').hidden = true;
        review.tabIndex = -1;
        review.focus({ preventScroll: true });
        review.scrollIntoView({ block: 'start' });
        return;
      }
      const el = root.querySelector('#red-' + nome + '-dialog');
      if (!el) return;
      if (nome === 'corretor') {
        const atualModo = usarOpenBot() ? 'openbot' : 'pessoal';
        el.querySelectorAll('input[name="red-corretor-modo"]').forEach((inp) => { inp.checked = inp.value === atualModo; });
      }
      s.janela = nome;
      el.showModal();
    }
    function fecharJanela() {
      if (!ativo()) return;
      root.querySelectorAll('dialog[open]').forEach((d) => d.close());
      s.janela = '';
      preencher();
    }
    root.querySelectorAll('[data-red-abrir]').forEach((b) => (b.onclick = () => { if (!s.ocupado) abrirJanela(b.dataset.redAbrir); }));
    root.querySelectorAll('[data-red-fechar]').forEach((b) => (b.onclick = () => { if (!s.ocupado) fecharJanela(); }));
    root.querySelectorAll('dialog').forEach((d) => {
      d.oncancel = (e) => { e.preventDefault(); if (!s.ocupado) fecharJanela(); };
      d.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file') e.preventDefault();
      });
    });
    root.querySelector('#red-digitar').onclick = () => form.elements.texto.focus();
    root.querySelector('#red-ver-parecer').onclick = () => abrirJanela('resultado');
    root.querySelectorAll('[data-red-fonte]').forEach((b) => {
      b.onclick = () => {
        const fonte = b.dataset.redFonte;
        fecharJanela();
        if (fonte === 'arquivo') abrirJanela('importar');
        else form.elements.tema.focus();
      };
    });
    const api = () => {
      const p = window.FirebaseSync;
      if (!p || !p.corrigirRedacao) throw Error('A conexão com sua conta ainda está carregando. Tente novamente.');
      return p;
    };
    function aviso(text, erro) {
      s.mensagem = text || '';
      s.erro = !!erro;
      if (!ativo()) { if (s.refresh) s.refresh(); return; }
      status.hidden = !text;
      status.textContent = text || '';
      status.dataset.erro = erro ? 'true' : 'false';
      root.querySelector('#red-importar-status').textContent = s.janela === 'importar' ? text || '' : '';
    }
    function ocupado(value) {
      s.ocupado = value;
      if (!ativo()) { if (s.refresh) s.refresh(); return; }
      const est = estadoRedacao(s.redacao);
      const emFila = est.code === 's1' || est.code === 's2';
      root.querySelectorAll('#red-form input,#red-form textarea,#red-form button,#red-nova,[data-red-editar],[data-red-abrir],[data-red-fechar],[data-red-mutar],[data-red-salvar],[data-red-retry]').forEach((el) => (el.disabled = value || !uid));
      if (emFila && !value) {
        root.querySelectorAll('#red-form input,#red-form textarea,#red-form button[type="submit"],#red-form [data-red-salvar]').forEach((el) => (el.disabled = true));
      }
      const btnCorrigir = root.querySelector('#red-corrigir');
      if (btnCorrigir) {
        if (value) btnCorrigir.textContent = usarOpenBot() ? 'Enviando…' : 'Corrigindo…';
        else if (emFila) btnCorrigir.textContent = est.label;
        else btnCorrigir.textContent = usarOpenBot() ? 'Enviar para o Papiro' : 'Corrigir redação';
      }
      root.querySelector('#red-transcrever').disabled = value || !uid || !s.arquivo || emFila;
    }
    function atualizarEtapas() {
      if (!ativo()) return;
      const r = s.redacao;
      const temTema = !!(r && String(r.tema || '').trim());
      const temParecer = !!(r && r.avaliacao);
      root.querySelectorAll('[data-red-etapa]').forEach((el) => {
        const n = Number(el.dataset.redEtapa);
        const done = (n === 1 && temTema) || (n === 2 && temParecer) || (n === 3 && temParecer);
        const active = (n === 1 && !temTema) || (n === 2 && temTema && !temParecer) || (n === 3 && temParecer);
        el.classList.toggle('is-done', done && !active);
        el.classList.toggle('is-active', active);
      });
    }
    function atualizarCriteriosResumo() {
      if (!ativo()) return;
      const box = root.querySelector('#red-criterios-resumo');
      if (!box) return;
      const r = s.redacao;
      const tags = [];
      if (r && r.banca && r.banca.trim()) tags.push('<span class="red-pill">Banca: ' + esc(r.banca.trim()) + '</span>');
      if (r && r.proposta && r.proposta.trim()) tags.push('<span class="red-pill">Proposta definida</span>');
      if (r && r.criterios && r.criterios.trim()) tags.push('<span class="red-pill">Critérios do edital</span>');
      if (tags.length) {
        box.classList.add('is-configurado');
        box.innerHTML = '<div class="red-criterios-tags">' + tags.join('') + '</div><button type="button" class="red-link-sutil" data-red-abrir="contexto">Editar</button>';
        box.querySelector('[data-red-abrir]').onclick = () => { if (!s.ocupado) abrirJanela('contexto'); };
      } else {
        box.classList.remove('is-configurado');
        box.textContent = 'Opcional · personalize banca, proposta e critérios do edital.';
      }
    }
    function contagem() {
      if (!ativo()) return;
      const palavras = R.palavras(s.redacao && s.redacao.texto);
      const linhas = estimarLinhas(palavras);
      root.querySelector('#red-contagem').textContent =
        palavras.toLocaleString('pt-BR') +
        (palavras === 1 ? ' palavra' : ' palavras') +
        ' · ' +
        (linhas > 0 ? '~' + linhas + (linhas === 1 ? ' linha' : ' linhas') : '0 linhas');
      const estadoEl = root.querySelector('#red-estado-salvo');
      if (estadoEl) {
        estadoEl.textContent = s.sujo ? 'Alterações não salvas' : s.redacao && s.redacao.id ? 'Salvo na conta' : 'Rascunho';
      }
      atualizarEtapas();
    }
    async function enviarParaPapiro(redacaoAlvo) {
      if (s.ocupado || !redacaoAlvo) return;
      try { R.preparar(redacaoAlvo, true); } catch (err) { aviso(err.message, true); return; }
      ocupado(true);
      aviso('Enviando sua redação para a fila do Papiro (OpenBot)…');
      try {
        const res = await api().enviarRedacaoOpenBot(redacaoAlvo);
        if (atual !== s) return;
        s.redacao = res.essay;
        s.lista = [res.essay, ...s.lista.filter((r) => r.id !== res.essay.id)];
        s.fila = { ...s.fila, [res.essay.id]: res.job };
        s.sujo = false;
        biblioteca();
        preencher();
        aviso(res.duplicated
          ? 'Esta redação já está na fila do Papiro. Nenhum envio duplicado foi criado.'
          : 'Redação enviada ao Papiro. O parecer voltará nesta mesma redação automaticamente.');
        if (ativo()) abrirJanela('resultado');
      } catch (err) {
        aviso(window.QuestoesIA.mensagemErro(err).replace(/ Seu texto foi preservado\./g, '') + ' Seu texto foi preservado.', true);
      } finally {
        ocupado(false);
      }
    }
    function parecer() {
      if (!ativo()) { if (s.refresh) s.refresh(); return; }
      const el = root.querySelector('#red-parecer'),
        r = s.redacao,
        est = estadoRedacao(r),
        original = r && r.avaliacao;
      if (!r || (!original && !['s1', 's2', 's4'].includes(est.code))) {
        el.hidden = true;
        return;
      }
      el.hidden = false;
      const palavras = R.palavras(r.texto);
      if (!original) {
        const job = est.job || {};
        const tentativa = job.attempt > 1 ? ' · Tentativa ' + job.attempt : '';
        const dtEnvio = formatarDataCurta(job.requestedAt || r.atualizadoEm || r.criadoEm);
        const eyebrowFila = 'OPENBOT · PAPIRO' + (r.banca && r.banca.trim() ? ' · ' + esc(r.banca.trim().toUpperCase()) : '');
        const corpoFila = est.code === 's4'
          ? '<div class="notice pad"><strong class="danger">Não foi possível concluir a correção.</strong><p>' +
            esc(job.errorMessage || 'O corretor não respondeu a tempo. Seu texto original foi preservado.') +
            '</p><p class="sub">Tente novamente sem criar uma cópia duplicada ou revise o texto antes de reenviar.</p></div>' +
            '<div class="start pad">' +
            '<button type="button" class="btn" data-red-retry>Tentar novamente</button>' +
            '<button type="button" class="soft" data-red-revisar>Revisar texto</button>' +
            '</div>'
          : '<div class="notice pad"><strong>' +
            (est.code === 's2' ? 'Papiro está corrigindo sua redação agora.' : 'Redação na fila automática do Papiro.') +
            '</strong><p>' +
            (est.code === 's2'
              ? 'O parecer formativo (pontos fortes, pontos fracos e Como melhorar) aparecerá nesta mesma redação assim que terminar.'
              : 'A rotina do OpenBot verifica a fila a cada poucos minutos. Você pode continuar estudando; o parecer volta nesta mesma redação.') +
            '</p></div>';
        el.innerHTML =
          '<button type="button" class="back text" data-library>‹ Minhas redações</button>' +
          '<div class="red-parecer-cab">' +
          '<div><p class="qia-eyebrow">' + eyebrowFila + '</p><h2 id="red-resultado-titulo">' + esc(r.tema) + '</h2>' +
          '<p class="sub"><span class="status ' + est.code + '"><i aria-hidden="true"></i>' + esc(est.label) + '</span> · ' +
          palavras.toLocaleString('pt-BR') + ' palavras' + (dtEnvio ? ' · ' + dtEnvio : '') + tentativa + '</p></div>' +
          (est.code === 's4' ? '<button type="button" class="red-fechar-x" data-red-revisar aria-label="Voltar ao editor">×</button>' : '') +
          '</div>' +
          '<div class="red-parecer-corpo">' +
          corpoFila +
          '<details class="red-original-box" open><summary>Conferir o original preservado</summary><p class="red-original">' + esc(r.texto) + '</p></details>' +
          '</div>';
        el.querySelector('[data-library]').onclick = () => {
          root.classList.remove('reading');
          root.querySelector('#review').hidden = true;
          root.querySelector('#red-biblioteca').scrollIntoView({ block: 'start' });
        };
        const btnRetry = el.querySelector('[data-red-retry]');
        if (btnRetry) btnRetry.onclick = () => enviarParaPapiro(r);
        el.querySelectorAll('[data-red-revisar]').forEach((b) => (b.onclick = () => {
          if (s.ocupado) return;
          root.classList.remove('reading');
          preencher();
          root.querySelector('#red-editor').scrollIntoView({ block: 'start' });
          form.elements.texto.focus({ preventScroll: true });
        }));
        return;
      }
      const a = original && {
        ...original,
        resumo: String(original.resumo || 'Resumo ausente.'),
        criterios: Array.isArray(original.criterios) ? original.criterios.filter(Boolean) : [],
        ajustes: Array.isArray(original.ajustes) ? original.ajustes.filter(Boolean) : []
      };
      const partes = a.resumo.match(/^Pontos fortes:\s*([\s\S]+?)\s*Pontos fracos:\s*([\s\S]+)$/i);
      const diagnostico = partes
        ? '<div class="balance"><section><h3><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l4 4L19 6"/></svg>Pontos fortes</h3><p>'+esc(partes[1])+'</p></section><section><h3><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5m0 3v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0"/></svg>Pontos fracos</h3><p>'+esc(partes[2])+'</p></section></div>'
        : '<section class="red-diagnostico"><h3>Visão geral (diagnóstico)</h3><p>'+esc(a.resumo)+'</p></section>';
      const ligados = new Set();
      function melhoria(c) {
        const exemplos = a.ajustes.filter(x => c.trecho && x.trecho === c.trecho);
        const paragrafo = c.trecho && r.texto.indexOf(c.trecho) >= 0 && r.texto.indexOf(c.trecho) === r.texto.lastIndexOf(c.trecho)
          ? r.texto.slice(0,r.texto.indexOf(c.trecho)).split(/\n+/).length : null;
        exemplos.forEach(x=>ligados.add(x));
        return '<details><summary>'+(paragrafo?'<small>'+paragrafo+'º parágrafo</small>':'')+'Como melhorar</summary><div class="editNote">'+
          (c.trecho ? '<blockquote><b>Seu trecho</b>'+esc(c.trecho)+'</blockquote>' : '')+
          exemplos.filter(x=>x.explicacao).map(x=>'<p><strong>O que pesa no critério</strong>'+esc(x.explicacao)+'</p>').join('')+
          '<p><strong>Como ajustar</strong>'+esc(c.sugestao)+'</p>'+
          exemplos.map(x=>'<blockquote><b>Reescrita possível</b>'+esc(x.sugestao)+'</blockquote>').join('')+'</div></details>';
      }
      const eyebrow = 'PARECER FORMATIVO' +
        (r.banca && r.banca.trim() ? ' · ' + esc(r.banca.trim().toUpperCase()) : '') +
        (r.corretor && r.corretor.trim() ? ' · ' + esc(r.corretor.trim().toUpperCase()) : '');
      el.innerHTML =
        '<button type="button" class="back text" data-library>‹ Minhas redações</button><div class="red-parecer-cab">' +
        '<div><p class="qia-eyebrow">' + eyebrow + '</p><h2 id="red-resultado-titulo">' + esc(r.tema) + '</h2>' +
        '<p class="sub">' + palavras.toLocaleString('pt-BR') + ' palavras · Análise estruturada em ' + a.criterios.length + ' critérios</p></div>' +
        '<button type="button" class="red-fechar-x" data-red-fechar aria-label="Fechar correção">×</button></div>' +
        '<div class="red-parecer-corpo">' +
        diagnostico +
        '<div class="rule"><h3>Avaliação por critério</h3><div class="red-criterios">' +
        a.criterios
          .map(
            (c, i) =>
              '<article class="crit"><h3><span class="blue">'+(i+1)+'.</span> '+esc(c.nome)+'</h3>'+
              '<p>'+esc(c.analise)+'</p>'+melhoria(c)+
              '</article>',
          )
          .join('') +
        '</div></div>' +
        (ligados.size === a.ajustes.length ? '' : '<div><p class="red-secao-label">Como melhorar o texto</p><div class="red-ajustes-lista">' +
        (a.ajustes.length
          ? a.ajustes.filter(x=>!ligados.has(x))
              .map(
                (c) =>
                  '<article class="crit editNote">' +
                  '<p class="red-ajuste-old"><strong>Você escreveu:</strong> “' + esc(c.trecho) + '”</p>' +
                  '<p class="red-ajuste-exp">' + esc(c.explicacao) + '</p>' +
                  '<p class="red-ajuste-new"><strong>Exemplo de revisão:</strong> ' + esc(c.sugestao) + '</p>' +
                  '</article>',
              )
              .join('')
          : '<p class="sub">Não foram apontados ajustes pontuais neste parecer.</p>') +
        '</div></div>') +
        '<section class="exercise"><h3>Seu próximo treino</h3><p>' + esc(a.proximoTreino || 'Nenhum treino registrado.') + '</p></section>' +
        '<details class="red-original-box"><summary>Conferir o original preservado</summary><p class="red-original">' + esc(r.texto) + '</p></details>' +
        '</div>' +
        '<div class="red-parecer-rodape rule">' +
        '<span class="red-aviso-formativo">Avaliação formativa para treino — não substitui nota oficial de banca.</span>' +
        '<div class="red-parecer-acoes"><button type="button" class="botao-quieto" data-red-fechar>Voltar ao texto</button><button type="button" class="botao" data-red-salvar>Salvar correção</button></div>' +
        '</div>';
      el.querySelector('[data-library]').onclick = () => {
        root.classList.remove('reading');
        root.querySelector('#review').hidden = true;
        root.querySelector('#red-biblioteca').scrollIntoView({ block: 'start' });
      };
      el.querySelectorAll('[data-red-salvar]').forEach((b) => (b.onclick = salvar));
      el.querySelectorAll('[data-red-fechar]').forEach((b) => (b.onclick = () => { if (!s.ocupado) fecharJanela(); }));
    }
    function biblioteca() {
      if (!ativo()) { if (s.refresh) s.refresh(); return; }
      const ativas = s.lista.filter((r) => !r.excluidoEm);
      const lixeira = s.lista.filter((r) => !!r.excluidoEm);
      const corrigidas = ativas.filter((r) => r.avaliacao);
      const rascunhos = ativas.length - corrigidas.length;
      const totalPalavras = ativas.reduce((acc, r) => acc + R.palavras(r.texto), 0);
      const mediaPalavras = ativas.length ? Math.round(totalPalavras / ativas.length) : 0;
      const agora = new Date();
      const mesAtual = agora.getMonth();
      const anoAtual = agora.getFullYear();
      const corrigidasMes = corrigidas.filter((r) => {
        const dt = new Date(r.corrigidaEm || r.atualizadoEm || r.criadoEm || '');
        return !Number.isNaN(dt.getTime()) && dt.getMonth() === mesAtual && dt.getFullYear() === anoAtual;
      }).length;
      const seteDiasAtras = Date.now() - 7 * 86400000;
      const naSemana = ativas.filter((r) => {
        const dt = new Date(r.corrigidaEm || r.atualizadoEm || r.criadoEm || '');
        return !Number.isNaN(dt.getTime()) && dt.getTime() >= seteDiasAtras;
      }).length;

      root.querySelector('#red-resumo').innerHTML =
        '<div><span class="start"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h9M8 11l4 4L21 5"/></svg>Redações corrigidas</span><strong >' +
        corrigidas.length +
        '</strong><small class="red-kpi-meta' + (corrigidasMes ? ' is-positivo' : '') + '">' +
        (corrigidasMes ? '+' + corrigidasMes + ' este mês' : 'Pronto para o próximo treino') +
        '</small></div>' +
        '<div><span class="start"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16 16 4q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4M12 21h9"/></svg>Rascunhos ativos</span><strong >' +
        rascunhos +
        '</strong><small class="red-kpi-meta">' +
        (rascunhos ? 'Prontos para continuar' : 'Nenhum pendente') +
        '</small></div>' +
        '<div><span class="start"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4"/></svg>Palavras escritas</span><strong >' +
        totalPalavras.toLocaleString('pt-BR') +
        '</strong><small class="red-kpi-meta">' +
        (mediaPalavras ? 'Média ~' + mediaPalavras.toLocaleString('pt-BR') + ' / texto' : 'Comece sua primeira folha') +
        '</small></div>' +
        '<div><span class="start"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2"/></svg>Ritmo de treino</span><strong >' +
        naSemana + ' / sem' +
        '</strong><small class="red-kpi-meta' + (naSemana ? ' is-positivo' : '') + '">' +
        (naSemana ? 'Treino ativo nos últimos 7 dias' : 'Sem envios na semana') +
        '</small></div>';

      root.querySelectorAll('[data-red-filtro]').forEach((btn) => {
        const f = btn.dataset.redFiltro;
        const ativoTab = s.filtro === f;
        btn.classList.toggle('on', ativoTab);
        btn.setAttribute('aria-selected', String(ativoTab));
        btn.textContent = f === 'ativos' ? 'Ativas (' + ativas.length + ')' : 'Lixeira (' + lixeira.length + ')';
      });

      const lista = s.filtro === 'lixeira' ? lixeira : ativas;
      root.querySelector('#red-lista').innerHTML = lista.length
        ? lista
            .map((r) => {
              const est = estadoRedacao(r);
              const dt = formatarDataCurta((est.job && est.job.updatedAt) || r.corrigidaEm || r.atualizadoEm || r.criadoEm);
              const isAtual = !!(s.redacao && s.redacao.id && s.redacao.id === r.id);
              const meta = [r.banca ? esc(r.banca) : '', R.palavras(r.texto).toLocaleString('pt-BR') + ' palavras'].filter(Boolean).join(' · ');
              const acaoTxt = est.code === 's3' ? 'Ver correção' : (est.code === 's1' || est.code === 's2') ? 'Acompanhar' : est.code === 's4' ? 'Ver falha' : 'Continuar escrita';
              return (
                '<article class="item' + (isAtual ? ' on' : '') + '">' +
                '<div class="row"><span class="status ' + est.code + '"><i aria-hidden="true"></i>' + esc(est.label) + '</span>' +
                (dt ? '<span class="red-item-data red-mono">' + dt + '</span>' : '') +
                '</div>' +
                '<h3>' + esc(r.tema) + '</h3>' +
                '<p class="red-item-meta red-mono">' + meta + '</p>' +
                '<div class="start">' +
                (!r.excluidoEm
                  ? '<button type="button" class="text" data-red-editar="' + esc(r.id) + '">' + acaoTxt + '</button>' +
                    '<button type="button" class="text danger red-trash" data-red-mutar="' + esc(r.id) + '">Excluir</button>'
                  : '<button type="button" class="text" data-red-mutar="' + esc(r.id) + '">Restaurar</button>') +
                '</div></article>'
              );
            })
            .join('')
        : '<div class="estudo-vazio red-vazio"><strong>' +
          (s.filtro === 'lixeira' ? 'A lixeira está vazia.' : 'Seu primeiro texto começa aqui.') +
          '</strong><p>' +
          (s.filtro === 'lixeira' ? 'Redações excluídas podem ser restauradas por aqui.' : 'Clique em + Nova redação para escrever ou enviar foto/PDF.') +
          '</p></div>';

      root.querySelectorAll('[data-red-editar]').forEach((b) => {
        const card = b.closest('article');
        card.onclick = (event) => {
          if (!event.target.closest('button, a') && window.getSelection()?.type !== 'Range') b.click();
        };
        b.onclick = async () => {
          if (s.ocupado) return;
          if (s.sujo && !(await confirmar('Há alterações não salvas. Abrir outra redação sem guardá-las?', 'Abrir outra', 'Alterações não salvas'))) return;
          if (!ativo()) return;
          s.redacao = JSON.parse(JSON.stringify(s.lista.find((r) => r.id === b.dataset.redEditar)));
          s.sujo = false;
          preencher();
          biblioteca();
          const est = estadoRedacao(s.redacao);
          if (s.redacao.avaliacao || ['s1', 's2', 's4'].includes(est.code)) abrirJanela('resultado');
          else {
            const editor = root.querySelector('#red-editor');
            editor.scrollIntoView({ block: 'start' });
            form.elements.tema.focus({ preventScroll: true });
          }
        };
      });
      root.querySelectorAll('[data-red-mutar]').forEach((b) => {
        b.onclick = async () => {
          if (s.ocupado) return;
          const r = s.lista.find((item) => item.id === b.dataset.redMutar);
          if (!r) return;
          if (s.redacao && s.redacao.id === r.id && s.sujo) {
            aviso('Salve as alterações antes de excluir esta redação.', true);
            return;
          }
          if (!r.excluidoEm && !(await confirmar('Mover esta redação para a lixeira? O original e a correção poderão ser restaurados.', 'Mover para a lixeira', 'Excluir redação'))) return;
          if (atual !== s) return;
          ocupado(true);
          try {
            const saved = await api().salvarRedacao({ ...r, excluidoEm: r.excluidoEm ? '' : new Date().toISOString() });
            if (atual !== s) return;
            s.lista = [saved, ...s.lista.filter((x) => x.id !== saved.id)];
            if (s.redacao && s.redacao.id === saved.id) s.redacao = saved.excluidoEm ? null : saved;
            preencher();
            biblioteca();
            aviso(saved.excluidoEm ? 'Redação movida para a lixeira.' : 'Redação restaurada.');
          } catch (e) {
            aviso(window.QuestoesIA.mensagemErro(e), true);
          } finally {
            ocupado(false);
          }
        };
      });
    }
    function preencher() {
      if (!ativo()) { if (s.refresh) s.refresh(); return; }
      root.classList.remove('reading');
      const review = root.querySelector('#review');
      if (review.querySelector('#red-parecer')) {
        root.querySelector('#red-resultado-dialog').append(root.querySelector('#red-parecer'));
        review.innerHTML = '<div class="empty-review"><h2>Minhas redações</h2><p>Selecione uma redação ou comece um novo texto.</p></div>';
      }
      review.hidden = !!s.redacao;
      root.querySelector('#red-editor').hidden = !s.redacao;
      for (const key of ['tema', 'banca', 'proposta', 'criterios', 'texto'])
        if (document.activeElement !== form.elements[key]) form.elements[key].value = (s.redacao && s.redacao[key]) || '';
      contagem();
      atualizarCriteriosResumo();
      parecer();
      const estVer = estadoRedacao(s.redacao);
      const btnVer = root.querySelector('#red-ver-parecer');
      btnVer.hidden = !(s.redacao && (s.redacao.avaliacao || ['s1', 's2', 's4'].includes(estVer.code)));
      btnVer.textContent = s.redacao && s.redacao.avaliacao ? 'Ver correção' : 'Ver status';
      ocupado(s.ocupado);
    }
    async function salvar() {
      if (!s.redacao || s.ocupado) return;
      ocupado(true);
      aviso('Salvando sua redação…');
      try {
        const saved = await api().salvarRedacao(s.redacao);
        if (atual !== s) return;
        s.redacao = saved;
        s.lista = [saved, ...s.lista.filter((r) => r.id !== saved.id)];
        s.sujo = false;
        biblioteca();
        preencher();
        aviso('Redação salva na sua conta.');
      } catch (e) {
        aviso(window.QuestoesIA.mensagemErro(e) + ' Seu texto continua nesta tela.', true);
      } finally {
        ocupado(false);
      }
    }
    const abrirIA = () => {
      if (window.QuestoesIAUI && typeof window.QuestoesIAUI.abrirConfigIA === 'function') window.QuestoesIAUI.abrirConfigIA();
      else location.hash = '#cadernos';
    };
    const redIaBtn = root.querySelector('#red-ia-btn');
    const redIaLabel = root.querySelector('#red-ia-label');
    if (redIaBtn) redIaBtn.onclick = () => {
      if (podeOpenBot()) abrirJanela('corretor');
      else abrirIA();
    };
    const corretorConfigBtn = root.querySelector('#red-corretor-config-ia');
    if (corretorConfigBtn) corretorConfigBtn.onclick = () => { fecharJanela(); abrirIA(); };
    const corretorSalvarBtn = root.querySelector('#red-corretor-salvar');
    if (corretorSalvarBtn) corretorSalvarBtn.onclick = () => {
      const marcado = root.querySelector('input[name="red-corretor-modo"]:checked');
      s.modoCorretor = marcado && marcado.value === 'pessoal' ? 'pessoal' : 'openbot';
      try { localStorage.setItem(CHAVE_CORRETOR, s.modoCorretor); } catch (_) {}
      fecharJanela();
      atualizarBadgeIA();
      ocupado(s.ocupado);
      aviso(s.modoCorretor === 'openbot'
        ? 'Corretor definido para OpenBot · Papiro.'
        : 'Corretor definido para sua IA pessoal gratuita.');
    };
    const sobreIaBtn = root.querySelector('#red-sobre-ia');
    if (sobreIaBtn) sobreIaBtn.onclick = () => { fecharJanela(); abrirIA(); };
    const atualizarBadgeIA = () => {
      if (!uid || !redIaLabel) return;
      if (podeOpenBot() && usarOpenBot()) {
        redIaLabel.textContent = 'OpenBot · Papiro';
        if (redIaBtn) {
          redIaBtn.classList.remove('pendente');
          redIaBtn.title = 'Correção automática ativa com Papiro (OpenBot). Clique para alternar para sua IA pessoal.';
        }
        return;
      }
      if (!window.FirebaseSync || typeof window.FirebaseSync.statusIAPessoal !== 'function') return;
      window.FirebaseSync.statusIAPessoal().then((info) => {
        if (!ativo() || !redIaLabel.isConnected) return;
        const nomes = { gemini: 'Gemini', groq: 'Groq', openrouter: 'OpenRouter' };
        const ativa = !!(info && info.configurado);
        redIaLabel.textContent = ativa ? ('IA · ' + (nomes[info.provedor] || info.provedor || 'Ativa')) : 'Ativar IA grátis';
        if (redIaBtn) {
          redIaBtn.classList.toggle('pendente', !ativa);
          redIaBtn.title = ativa
            ? 'IA ativa: ' + (nomes[info.provedor] || info.provedor) + ' (' + info.modelo + '). Clique para trocar ou conectar outra IA gratuita.'
            : 'Ative sua IA gratuita em 1 clique para corrigir e transcrever redações.';
        }
      }).catch(() => {});
    };
    atualizarBadgeIA();
    if (s.iaListener) window.removeEventListener('gabaritei-ia-conectada', s.iaListener);
    s.iaListener = () => { if (ativo()) atualizarBadgeIA(); };
    window.addEventListener('gabaritei-ia-conectada', s.iaListener);
    root.querySelector('#red-nova').onclick = async () => {
      if (s.ocupado) return;
      if (s.sujo && !(await confirmar('Há alterações não salvas. Começar outra redação sem guardá-las?', 'Começar outra', 'Alterações não salvas'))) return;
      if (atual !== s) return;
      s.redacao = nova();
      s.sujo = false;
      s.arquivo = null;
      form.elements.arquivo.value = '';
      root.querySelector('#red-arquivo-info').textContent = 'Nenhum arquivo selecionado.';
      preencher();
      biblioteca();
      aviso('');
      root.querySelector('#red-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
      abrirJanela('entrada');
    };
    form.elements.arquivo.onchange = () => {
      try {
        const file = form.elements.arquivo.files[0];
        if (!file) { s.arquivo = null; return; }
        R.validarArquivo(file);
        s.arquivo = file;
        root.querySelector('#red-arquivo-info').textContent = file.name;
        aviso('Arquivo selecionado. Clique em Transcrever arquivo para importar o texto.');
      } catch (err) {
        s.arquivo = null;
        form.elements.arquivo.value = '';
        aviso(err.message, true);
      } finally {
        ocupado(false);
      }
    };
    root.querySelector('#red-transcrever').onclick = async () => {
      if (s.ocupado || !s.redacao || !s.arquivo) return;
      if (s.redacao.texto.trim() && !(await confirmar('A transcrição substituirá o texto do editor. Se houver uma correção salva, ela continuará no histórico. Continuar?', 'Transcrever e substituir', 'Importar redação'))) return;
      if (atual !== s) return;
      const arquivo = s.arquivo;
      ocupado(true);
      aviso('Preparando o arquivo para transcrição…');
      try {
        const mime = R.validarArquivo(arquivo);
        const bytes = new Uint8Array(await arquivo.arrayBuffer());
        if (mime === 'application/pdf') {
          if (!window.PDFLib) {
            if (!pdfPromise)
              pdfPromise = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = 'assets/vendor/pdf-lib-1.17.1.min.js';
                script.onload = resolve;
                script.onerror = () => { pdfPromise = null; script.remove(); reject(Error('Não foi possível abrir o leitor de PDF. Confira sua conexão.')); };
                document.head.appendChild(script);
              });
            await pdfPromise;
          }
          const pdf = await window.PDFLib.PDFDocument.load(bytes);
          if (pdf.getPageCount() > 5) throw Error('Use um PDF de até 5 páginas para transcrever a redação.');
        }
        let binary = '';
        for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
        const resultado = await api().transcreverRedacao({ inlineData: { mimeType: mime, data: btoa(binary) } }, (t) => aviso(t));
        if (atual !== s) return;
        if (s.redacao.avaliacao) s.redacao = { ...s.redacao, id: '', avaliacao: null, criadoEm: '', atualizadoEm: '', corrigidaEm: '', corretor: '', openbotRequestId: '' };
        s.redacao.texto = resultado.texto;
        s.sujo = true;
        s.arquivo = null;
        if (ativo()) {
          form.elements.arquivo.value = '';
          root.querySelector('#red-arquivo-info').textContent = 'Transcrição concluída. O arquivo não fica salvo.';
        }
        preencher();
        fecharJanela();
        aviso('Texto transcrito. Confira a leitura antes de corrigir.' + (resultado.observacoes.length ? ' ' + resultado.observacoes.join(' ') : ''));
        if (ativo()) form.elements.texto.focus();
      } catch (err) {
        aviso(/encrypt|password/i.test(err.message) ? 'Este PDF está protegido por senha. Use uma cópia desbloqueada.' : window.QuestoesIA.mensagemErro(err), true);
      } finally {
        ocupado(false);
      }
    };
    form.oninput = (e) => {
      if (!s.redacao || !['tema', 'banca', 'proposta', 'criterios', 'texto'].includes(e.target.name)) return;
      if (s.redacao.avaliacao) {
        s.redacao = { ...s.redacao, id: '', avaliacao: null, criadoEm: '', atualizadoEm: '', corrigidaEm: '', corretor: '', openbotRequestId: '' };
        aviso('Você está criando uma nova versão. A correção anterior continua no histórico.');
        parecer();
      }
      s.redacao[e.target.name] = e.target.value;
      s.sujo = true;
      contagem();
      if (['banca', 'proposta', 'criterios'].includes(e.target.name)) atualizarCriteriosResumo();
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (s.ocupado || !s.redacao) return;
      if (usarOpenBot()) {
        await enviarParaPapiro(s.redacao);
        return;
      }
      try { R.preparar(s.redacao, true); } catch (err) { aviso(err.message, true); return; }
      if (s.redacao.avaliacao) s.redacao = { ...s.redacao, id: '', avaliacao: null, criadoEm: '', atualizadoEm: '', corrigidaEm: '', corretor: '', openbotRequestId: '' };
      ocupado(true);
      aviso('Lendo seu texto e os critérios informados…');
      try {
        const assessment = await api().corrigirRedacao(s.redacao, (t) => aviso(t));
        if (atual !== s) return;
        s.redacao = { ...s.redacao, avaliacao: assessment, corrigidaEm: new Date().toISOString() };
        s.sujo = true;
        parecer();
        aviso('Correção pronta. Salvando o original e o parecer…');
        try {
          const saved = await api().salvarRedacao(s.redacao);
          if (atual !== s) return;
          s.redacao = saved;
          s.lista = [saved, ...s.lista.filter((r) => r.id !== saved.id)];
          s.sujo = false;
          biblioteca();
          aviso('Correção salva com o texto original.');
        } catch (err) {
          aviso('A correção está pronta, mas não foi salva na nuvem. Use Salvar correção para tentar novamente.', true);
        }
        preencher();
        if (ativo()) abrirJanela('resultado');
      } catch (err) {
        aviso(window.QuestoesIA.mensagemErro(err).replace(/ Seu texto foi preservado\./g, '') + ' Seu texto foi preservado.', true);
      } finally {
        ocupado(false);
      }
    };
    root.querySelectorAll('[data-red-filtro]').forEach((btn) => {
      btn.onclick = () => { s.filtro = btn.dataset.redFiltro; biblioteca(); };
    });
    root.querySelectorAll('#red-form [data-red-salvar]').forEach((b) => (b.onclick = salvar));
    s.refresh = () => {
      if (!ativo()) return;
      preencher();
      biblioteca();
      ocupado(s.ocupado);
      aviso(s.mensagem, s.erro);
    };
    s.refresh();
    if (s.janela) abrirJanela(s.janela);
    if (!uid) {
      aviso('Entre com Google para guardar redações e acessar seu histórico.');
      root.querySelector('#red-lista').innerHTML = '<div class="estudo-vazio red-vazio"><strong>Entre para salvar suas redações</strong><p>Suas versões, rascunhos e pareceres ficam privados na sua conta Google.</p></div>';
      return;
    }
    if (podeOpenBot() && typeof window.FirebaseSync.observarFilaRedacoesOpenBot === 'function' && !s.unsubFila) {
      s.unsubFila = window.FirebaseSync.observarFilaRedacoesOpenBot(async (novoMapa) => {
        if (atual !== s) return;
        const anterior = s.fila || {};
        s.fila = novoMapa || {};
        const recarregar = [];
        for (const [id, job] of Object.entries(s.fila)) {
          const prev = anterior[id];
          const itemLista = s.lista.find((r) => r.id === id);
          if (job && job.status === 'completed' && ((itemLista && !itemLista.avaliacao) || (prev && prev.status !== 'completed'))) {
            recarregar.push(id);
          }
        }
        for (const id of recarregar) {
          try {
            const atualizada = await api().lerRedacaoPorId(id);
            if (atual !== s || !atualizada) continue;
            s.lista = [atualizada, ...s.lista.filter((r) => r.id !== atualizada.id)];
            if (s.redacao && s.redacao.id === atualizada.id && !s.sujo) {
              s.redacao = JSON.parse(JSON.stringify(atualizada));
              if (ativo()) {
                parecer();
                abrirJanela('resultado');
                aviso('Parecer do Papiro pronto nesta redação.');
              }
            }
          } catch (_) {}
        }
        if (ativo()) {
          biblioteca();
          if (s.redacao && !s.sujo && root.classList.contains('reading')) parecer();
          ocupado(s.ocupado);
        }
      });
    }
    if (!s.carregada) {
      s.carregada = true;
      try {
        Promise.all([
          api().listarRedacoes(),
          podeOpenBot() && typeof api().listarFilaRedacoesOpenBot === 'function'
            ? api().listarFilaRedacoesOpenBot().catch(() => ({}))
            : Promise.resolve({})
        ]).then(([items, filaInicial]) => { if (atual === s) { s.lista = items; s.fila = { ...filaInicial, ...(s.fila || {}) };
          if (ativo() && root.clientWidth>900 && !s.redacao && !s.sujo && !s.ocupado && !s.janela && !s.filtro?.includes('lixeira')) {
            const primeira = items.find(r=>!r.excluidoEm && (r.avaliacao || ['s1','s2','s4'].includes(estadoRedacao(r).code)));
            if (primeira) {
              s.redacao = JSON.parse(JSON.stringify(primeira));
              preencher();
              root.querySelector('#review').replaceChildren(root.querySelector('#red-parecer'));
              root.querySelector('#review').hidden=false;
              root.querySelector('#red-editor').hidden=true;
            }
          }
          biblioteca(); } }).catch((e) => { s.carregada = false; aviso(window.QuestoesIA.mensagemErro(e), true); });
      } catch (e) {
        s.carregada = false;
        aviso(e.message, true);
      }
    }
  }
  window.RedacoesUI = {
    render,
    mount,
    setUsuario: (uid) => {
      if (atual && atual.uid !== uid) {
        if (typeof atual.unsubFila === 'function') {
          try { atual.unsubFila(); } catch (_) {}
        }
        atual = null;
      }
    },
    ocupado: () => !!(atual && (atual.ocupado || atual.sujo)),
  };
  window.addEventListener('beforeunload', (e) => { if (atual && (atual.ocupado || atual.sujo)) { e.preventDefault(); e.returnValue = ''; } });
})();

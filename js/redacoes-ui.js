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
    excluidoEm: '',
  });
  function sessao(uid) {
    if (!atual || atual.uid !== uid)
      atual = {
        uid,
        redacao: null,
        lista: [],
        carregada: false,
        ocupado: false,
        sujo: false,
        mensagem: '',
        erro: false,
        filtro: 'ativos',
        arquivo: null,
        janela: '',
      };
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
    return `<section class="redacoes" id="redacoes">
    <header class="qia-cabecalho red-cabecalho">
      <div>
        <p class="qia-eyebrow">DA ESCRITA AO PRÓXIMO TREINO</p>
        <h1>Redações</h1>
        <p class="sub">Escreva no editor ou envie foto/PDF da folha manuscrita para receber parecer formativo por critério.</p>
      </div>
      <div class="red-cabecalho-acoes">
        <button type="button" class="qia-ia-atalho red-ia-atalho" id="red-ia-btn" aria-label="Ajustar minha IA" title="Escolher ou conectar IA gratuita (Gemini, Groq ou OpenRouter)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/></svg>
          <span id="red-ia-label">IA</span>
        </button>
        <button type="button" class="botao red-nova-btn" id="red-nova">+ Nova redação</button>
      </div>
    </header>
    <div class="qia-status" role="status" aria-live="polite" hidden></div>
    <div class="red-resumo" id="red-resumo"></div>
    <div class="red-layout">
      <section class="card red-editor" id="red-editor" hidden>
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
            <textarea id="red-texto" name="texto" maxlength="16000" rows="16" placeholder="Comece sua redação aqui…" spellcheck="true"></textarea>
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
      <aside class="card red-biblioteca" id="red-biblioteca">
        <div class="red-bib-topo">
          <h2>Minhas redações</h2>
          <div class="red-seg" role="tablist" aria-label="Filtrar redações">
            <button type="button" role="tab" class="red-seg-btn is-ativo" data-red-filtro="ativos" aria-selected="true">Ativas (0)</button>
            <button type="button" role="tab" class="red-seg-btn" data-red-filtro="lixeira" aria-selected="false">Lixeira (0)</button>
          </div>
        </div>
        <div id="red-lista" class="red-lista"><p class="sub">Carregando suas redações…</p></div>
        <div class="red-bib-rodape">
          <span>Transcrição e parecer via IA</span>
          <button type="button" class="red-link-sutil red-sobre" data-red-abrir="sobre">Privacidade e cota</button>
        </div>
      </aside>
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
    function abrirJanela(nome) {
      if (!ativo()) return;
      root.querySelectorAll('dialog[open]').forEach((d) => d.close());
      const el = root.querySelector('#red-' + nome + '-dialog');
      if (!el) return;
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
      root.querySelectorAll('#red-form input,#red-form textarea,#red-form button,#red-nova,[data-red-editar],[data-red-abrir],[data-red-fechar],[data-red-mutar],[data-red-salvar]').forEach((el) => (el.disabled = value || !uid));
      root.querySelector('#red-corrigir').textContent = value ? 'Corrigindo…' : 'Corrigir redação';
      root.querySelector('#red-transcrever').disabled = value || !uid || !s.arquivo;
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
    function parecer() {
      if (!ativo()) { if (s.refresh) s.refresh(); return; }
      const el = root.querySelector('#red-parecer'),
        r = s.redacao,
        a = r && r.avaliacao;
      el.hidden = !a;
      if (!a) return;
      const palavras = R.palavras(r.texto);
      const eyebrow = 'PARECER FORMATIVO' + (r.banca && r.banca.trim() ? ' · ' + esc(r.banca.trim().toUpperCase()) : '');
      el.innerHTML =
        '<div class="red-parecer-cab">' +
        '<div><p class="qia-eyebrow">' + eyebrow + '</p><h2 id="red-resultado-titulo">' + esc(r.tema) + '</h2>' +
        '<p class="sub">' + palavras.toLocaleString('pt-BR') + ' palavras · Análise estruturada em ' + a.criterios.length + ' critérios</p></div>' +
        '<button type="button" class="red-fechar-x" data-red-fechar aria-label="Fechar correção">×</button></div>' +
        '<div class="red-parecer-corpo">' +
        '<section class="red-diagnostico"><p class="red-secao-label">Visão geral (diagnóstico)</p><p>' + esc(a.resumo) + '</p></section>' +
        '<div><p class="red-secao-label">Avaliação por critério</p><div class="red-criterios">' +
        a.criterios
          .map(
            (c, i) =>
              '<article class="red-criterio red-criterio-' + (i % 4) + '">' +
              '<h3><span class="red-crit-num">' + (i + 1) + '.</span> ' + esc(c.nome) + '</h3>' +
              '<p class="red-crit-analise">' + esc(c.analise) + '</p>' +
              (c.trecho ? '<blockquote>“' + esc(c.trecho) + '”</blockquote>' : '') +
              '<p class="red-sugestao"><strong>Para o próximo texto:</strong> ' + esc(c.sugestao) + '</p>' +
              '</article>',
          )
          .join('') +
        '</div></div>' +
        '<div><p class="red-secao-label">Ajustes no texto</p><div class="red-ajustes-lista">' +
        (a.ajustes.length
          ? a.ajustes
              .map(
                (c) =>
                  '<article class="red-ajuste">' +
                  '<p class="red-ajuste-old"><strong>Você escreveu:</strong> “' + esc(c.trecho) + '”</p>' +
                  '<p class="red-ajuste-exp">' + esc(c.explicacao) + '</p>' +
                  '<p class="red-ajuste-new"><strong>Sugestão:</strong> ' + esc(c.sugestao) + '</p>' +
                  '</article>',
              )
              .join('')
          : '<p class="sub">Não foram apontados ajustes pontuais neste parecer.</p>') +
        '</div></div>' +
        '<section class="red-proximo"><p class="red-secao-label">Seu próximo treino</p><p>' + esc(a.proximoTreino) + '</p></section>' +
        '<details class="red-original-box"><summary>Conferir o original preservado</summary><p class="red-original">' + esc(r.texto) + '</p></details>' +
        '</div>' +
        '<div class="red-parecer-rodape">' +
        '<span class="red-aviso-formativo">Avaliação formativa para treino — não substitui nota oficial de banca.</span>' +
        '<div class="red-parecer-acoes"><button type="button" class="botao-quieto" data-red-fechar>Voltar ao texto</button><button type="button" class="botao" data-red-salvar>Salvar correção</button></div>' +
        '</div>';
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
        '<div class="red-kpi"><span class="red-kpi-rotulo">Redações corrigidas</span><strong class="red-kpi-valor red-mono">' +
        corrigidas.length +
        '</strong><span class="red-kpi-meta' + (corrigidasMes ? ' is-positivo' : '') + '">' +
        (corrigidasMes ? '+' + corrigidasMes + ' este mês' : 'Pronto para o próximo treino') +
        '</span></div>' +
        '<div class="red-kpi"><span class="red-kpi-rotulo">Rascunhos ativos</span><strong class="red-kpi-valor red-mono">' +
        rascunhos +
        '</strong><span class="red-kpi-meta">' +
        (rascunhos ? 'Prontos para continuar' : 'Nenhum pendente') +
        '</span></div>' +
        '<div class="red-kpi"><span class="red-kpi-rotulo">Palavras escritas</span><strong class="red-kpi-valor red-mono">' +
        totalPalavras.toLocaleString('pt-BR') +
        '</strong><span class="red-kpi-meta">' +
        (mediaPalavras ? 'Média ~' + mediaPalavras.toLocaleString('pt-BR') + ' / texto' : 'Comece sua primeira folha') +
        '</span></div>' +
        '<div class="red-kpi"><span class="red-kpi-rotulo">Ritmo de treino</span><strong class="red-kpi-valor red-mono">' +
        naSemana + ' / sem' +
        '</strong><span class="red-kpi-meta' + (naSemana ? ' is-positivo' : '') + '">' +
        (naSemana ? 'Treino ativo nos últimos 7 dias' : 'Sem envios na semana') +
        '</span></div>';

      root.querySelectorAll('[data-red-filtro]').forEach((btn) => {
        const f = btn.dataset.redFiltro;
        const ativoTab = s.filtro === f;
        btn.classList.toggle('is-ativo', ativoTab);
        btn.setAttribute('aria-selected', String(ativoTab));
        btn.textContent = f === 'ativos' ? 'Ativas (' + ativas.length + ')' : 'Lixeira (' + lixeira.length + ')';
      });

      const lista = s.filtro === 'lixeira' ? lixeira : ativas;
      root.querySelector('#red-lista').innerHTML = lista.length
        ? lista
            .map((r) => {
              const dt = formatarDataCurta(r.corrigidaEm || r.atualizadoEm || r.criadoEm);
              const isAtual = !!(s.redacao && s.redacao.id && s.redacao.id === r.id);
              const badgeCls = r.avaliacao ? 'is-corrigida' : 'is-rascunho';
              const meta = [r.banca ? esc(r.banca) : '', R.palavras(r.texto).toLocaleString('pt-BR') + ' palavras'].filter(Boolean).join(' · ');
              return (
                '<article class="red-item' + (isAtual ? ' is-atual' : '') + '">' +
                '<div class="red-item-topo"><span class="red-status-badge ' + badgeCls + '">' + (r.avaliacao ? 'Corrigida' : 'Rascunho') + '</span>' +
                (dt ? '<span class="red-item-data red-mono">' + dt + '</span>' : '') +
                '</div>' +
                '<h3>' + esc(r.tema) + '</h3>' +
                '<p class="red-item-meta red-mono">' + meta + '</p>' +
                '<div class="red-item-acoes">' +
                (!r.excluidoEm
                  ? '<button type="button" class="botao-quieto red-item-btn" data-red-editar="' + esc(r.id) + '">' + (r.avaliacao ? 'Ver correção' : 'Continuar escrita') + '</button>' +
                    '<button type="button" class="red-link-perigo" data-red-mutar="' + esc(r.id) + '">Excluir</button>'
                  : '<button type="button" class="botao-quieto red-item-btn" data-red-mutar="' + esc(r.id) + '">Restaurar</button>') +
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
        b.onclick = async () => {
          if (s.ocupado) return;
          if (s.sujo && !(await confirmar('Há alterações não salvas. Abrir outra redação sem guardá-las?', 'Abrir outra', 'Alterações não salvas'))) return;
          if (atual !== s) return;
          s.redacao = JSON.parse(JSON.stringify(s.lista.find((r) => r.id === b.dataset.redEditar)));
          s.sujo = false;
          preencher();
          biblioteca();
          if (s.redacao.avaliacao) abrirJanela('resultado');
          else root.querySelector('#red-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      root.querySelector('#red-editor').hidden = !s.redacao;
      for (const key of ['tema', 'banca', 'proposta', 'criterios', 'texto'])
        if (document.activeElement !== form.elements[key]) form.elements[key].value = (s.redacao && s.redacao[key]) || '';
      contagem();
      atualizarCriteriosResumo();
      parecer();
      root.querySelector('#red-ver-parecer').hidden = !(s.redacao && s.redacao.avaliacao);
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
    if (redIaBtn) redIaBtn.onclick = abrirIA;
    const sobreIaBtn = root.querySelector('#red-sobre-ia');
    if (sobreIaBtn) sobreIaBtn.onclick = () => { fecharJanela(); abrirIA(); };
    const atualizarBadgeIA = () => {
      if (!uid || !redIaLabel || !window.FirebaseSync || typeof window.FirebaseSync.statusIAPessoal !== 'function') return;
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
        if (s.redacao.avaliacao) s.redacao = { ...s.redacao, id: '', avaliacao: null, criadoEm: '', atualizadoEm: '', corrigidaEm: '' };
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
        s.redacao = { ...s.redacao, id: '', avaliacao: null, criadoEm: '', atualizadoEm: '', corrigidaEm: '' };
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
      try { R.preparar(s.redacao, true); } catch (err) { aviso(err.message, true); return; }
      if (s.redacao.avaliacao) s.redacao = { ...s.redacao, id: '', avaliacao: null, criadoEm: '', atualizadoEm: '', corrigidaEm: '' };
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
    if (!s.carregada) {
      s.carregada = true;
      try {
        api().listarRedacoes().then((items) => { if (atual === s) { s.lista = items; biblioteca(); } }).catch((e) => { s.carregada = false; aviso(window.QuestoesIA.mensagemErro(e), true); });
      } catch (e) {
        s.carregada = false;
        aviso(e.message, true);
      }
    }
  }
  window.RedacoesUI = {
    render,
    mount,
    setUsuario: (uid) => { if (atual && atual.uid !== uid) atual = null; },
    ocupado: () => !!(atual && (atual.ocupado || atual.sujo)),
  };
  window.addEventListener('beforeunload', (e) => { if (atual && (atual.ocupado || atual.sujo)) { e.preventDefault(); e.returnValue = ''; } });
})();

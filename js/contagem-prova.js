/* Contagem regressiva visual até a prova — módulo dedicado e testável.
   Inspira-se na visualização em grade de bloquinhos com entrada em cascata,
   preservando a identidade "papel, tinta e caneta azul" do Gabaritei OS. */
(function () {
  'use strict';

  const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const MAX_BLOCOS_DOM = 400;
  const OVERLAY_ID = 'modal-contagem-prova-overlay';
  const MARCOS_CHAVE = [100, 60, 30, 15, 7, 3, 1, 0];

  function infoMarcoChave(dias) {
    if (dias === 0) return { marco: 0, selo: 'Dia da prova', subtitulo: 'Chegou o grande dia. Confira o resumo da sua jornada até aqui:' };
    if (dias === 1) return { marco: 1, selo: 'Véspera da prova', subtitulo: 'É amanhã! Faça apenas revisões leves e descanse bem hoje:' };
    if (dias === 3) return { marco: 3, selo: 'Marco · 3 dias', subtitulo: 'Faltam apenas 3 dias. Hora de aparar arestas e manter a mente tranquila:' };
    if (dias === 7) return { marco: 7, selo: 'Última semana', subtitulo: 'Você entrou na última semana até a prova. Olha o que falta no calendário:' };
    if (dias === 15) return { marco: 15, selo: 'Marco · 15 dias', subtitulo: 'Faltam 15 dias. Hora de concentrar energia em revisões e no que mais cai:' };
    if (dias === 30) return { marco: 30, selo: 'Marco · 30 dias', subtitulo: 'Você chegou à marca de 30 dias para a prova. Veja seu mapa de reta final:' };
    if (dias === 60) return { marco: 60, selo: 'Marco · 60 dias', subtitulo: 'Faltam 60 dias para a prova. Momento ideal para acelerar revisões e simulados:' };
    if (dias === 100) return { marco: 100, selo: 'Marco · 100 dias', subtitulo: 'Faltam 100 dias para a prova. Um marco importante da sua preparação:' };
    return null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function limparNomeConcurso(nome) {
    return String(nome || '').replace(/\s*\((?:base|edital)\s+\d{4}\)/gi, '').trim() || 'Sua prova';
  }

  function parseISOLocal(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const partes = iso.split('-').map(Number);
    return new Date(partes[0], partes[1] - 1, partes[2], 12, 0, 0);
  }

  function formatarISOLocal(d) {
    const a = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return a + '-' + m + '-' + dia;
  }

  function horasSemanaisPlanejadas(state, D, hoje) {
    if (D && typeof D.metaSemanal === 'function') {
      const meta = D.metaSemanal(state, hoje);
      if (meta && Number(meta.horasAlvo) > 0) return Number(meta.horasAlvo);
    }
    const rotina = state && state.config && state.config.rotinaEstudos;
    if (rotina && rotina.dias && typeof rotina.dias === 'object') {
      let totalMin = 0;
      Object.keys(rotina.dias).forEach(function (k) {
        const d = rotina.dias[k];
        if (d && d.ativo && Number(d.minutos) > 0) totalMin += Number(d.minutos);
      });
      if (totalMin > 0) return Math.round((totalMin / 60) * 10) / 10;
    }
    return 0;
  }

  function calcular(state, D, hojeISO) {
    if (!state || !state.plano || !D) return null;
    const janela = state.plano.radar && state.plano.radar.janela_prova;
    const alvo = janela && janela[0];
    if (!alvo || typeof alvo !== 'string') return null;

    const mensal = /^\d{4}-\d{2}$/.test(alvo);
    const dataAlvoISO = mensal ? alvo + '-01' : (/^\d{4}-\d{2}-\d{2}$/.test(alvo) ? alvo : null);
    if (!dataAlvoISO) return null;

    const hoje = hojeISO || (typeof D.hojeISO === 'function' ? D.hojeISO() : formatarISOLocal(new Date()));
    const diasBrutos = typeof D.diffDias === 'function'
      ? D.diffDias(hoje, dataAlvoISO)
      : Math.round((parseISOLocal(dataAlvoISO) - parseISOLocal(hoje)) / 86400000);

    const passou = diasBrutos < 0;
    const ehHoje = diasBrutos === 0;
    const diasRestantes = Math.max(0, diasBrutos);
    const horasCorridas = diasRestantes * 24;
    const semanasCompletas = Math.floor(diasRestantes / 7);
    const horasSemana = horasSemanaisPlanejadas(state, D, hoje);
    const horasEstudo = (!passou && horasSemana > 0)
      ? Math.max(1, Math.round((diasRestantes / 7) * horasSemana))
      : null;

    const concurso = limparNomeConcurso(state.plano.concurso);
    const dataLabel = mensal
      ? (typeof D.formatarMesBR === 'function' ? D.formatarMesBR(alvo) : alvo) + ' (previsão)'
      : (typeof D.formatarDataBR === 'function' ? D.formatarDataBR(dataAlvoISO) : dataAlvoISO);

    let sabados = 0;
    let domingos = 0;
    const blocos = [];
    const totalBlocosReais = passou ? 0 : (diasRestantes + 1);
    const dtHoje = parseISOLocal(hoje);

    if (!passou && dtHoje) {
      const limiteRender = Math.min(totalBlocosReais, MAX_BLOCOS_DOM);
      for (let i = 0; i < totalBlocosReais; i++) {
        const d = new Date(dtHoje.getTime());
        d.setDate(dtHoje.getDate() + i);
        const dow = d.getDay();
        const isFds = dow === 0 || dow === 6;
        if (dow === 6) sabados++;
        if (dow === 0) domingos++;

        const ehUltimo = i === totalBlocosReais - 1;
        // Se passar do limite de renderização, mantém os primeiros (limiteRender - 1) e sempre o dia da prova.
        const deveIncluir = totalBlocosReais <= MAX_BLOCOS_DOM || i < (limiteRender - 1) || ehUltimo;
        if (!deveIncluir) continue;

        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const numero = i + 1;
        const isDiaHoje = i === 0;
        const sufixo = ehUltimo
          ? (isDiaHoje ? ' (Hoje · Dia da prova)' : (mensal ? ' (Início da previsão)' : ' (Dia da prova)'))
          : isDiaHoje ? ' (Hoje)' : isFds ? ' (Simulado)' : '';

        blocos.push({
          indice: numero,
          iso: formatarISOLocal(d),
          diaSemanaIdx: dow,
          diaSemana: DIAS_SEMANA[dow],
          dataCurta: dd + '/' + mm,
          ehHoje: isDiaHoje,
          ehProva: ehUltimo,
          ehFds: isFds,
          rotulo: ehUltimo ? '★' : String(numero),
          titulo: 'Dia ' + numero + ' · ' + DIAS_SEMANA[dow] + ', ' + dd + '/' + mm + sufixo
        });
      }
    }

    const prog = typeof D.progressoEdital === 'function' ? D.progressoEdital(state) : { total: 0, concluidos: 0, pct: 0 };
    const topicosTotal = Number(prog && prog.total) || 0;
    const topicosConcluidos = Number(prog && prog.concluidos) || 0;
    const topicosRestantes = Math.max(0, topicosTotal - topicosConcluidos);
    const semanasRitmo = Math.max(1, diasRestantes / 7);
    const topicosPorSemana = topicosRestantes > 0 ? Math.max(1, Math.round(topicosRestantes / semanasRitmo)) : 0;

    return {
      concurso: concurso,
      alvo: alvo,
      mensal: mensal,
      dataAlvoISO: dataAlvoISO,
      dataLabel: dataLabel,
      hoje: hoje,
      diasBrutos: diasBrutos,
      diasRestantes: diasRestantes,
      diasPassados: passou ? Math.abs(diasBrutos) : 0,
      passou: passou,
      ehHoje: ehHoje,
      horasCorridas: horasCorridas,
      horasSemana: horasSemana,
      horasEstudo: horasEstudo,
      sabados: sabados,
      domingos: domingos,
      semanasCompletas: semanasCompletas,
      totalBlocosReais: totalBlocosReais,
      blocosOcultos: Math.max(0, totalBlocosReais - blocos.length),
      blocos: blocos,
      topicosTotal: topicosTotal,
      topicosConcluidos: topicosConcluidos,
      topicosRestantes: topicosRestantes,
      topicosPorSemana: topicosPorSemana
    };
  }

  function deveAbrirBoasVindas(state, D, hojeISO) {
    if (!state || !state.plano) return false;
    if (state.plano.rascunho || state.plano.contagemBoasVindasExibida) return false;
    const dados = calcular(state, D, hojeISO);
    return Boolean(dados && !dados.passou);
  }

  function marcosExibidosParaAlvo(plano, dataAlvoISO) {
    if (!plano || plano.contagemMarcosAlvo !== dataAlvoISO || !Array.isArray(plano.contagemMarcosExibidos)) {
      return [];
    }
    return plano.contagemMarcosExibidos;
  }

  // Detecta se hoje é uma data-chave (100, 60, 30, 15, 7, 3, 1 ou 0 dias) ainda não exibida para esta data de prova.
  function detectarMarcoAutomatico(state, D, hojeISO) {
    if (!state || !state.plano || state.plano.rascunho) return null;
    const dados = calcular(state, D, hojeISO);
    if (!dados || dados.passou) return null;
    if (MARCOS_CHAVE.indexOf(dados.diasRestantes) === -1) return null;
    const exibidos = marcosExibidosParaAlvo(state.plano, dados.dataAlvoISO);
    if (exibidos.indexOf(dados.diasRestantes) !== -1) return null;
    return Object.assign({ dataAlvoISO: dados.dataAlvoISO }, infoMarcoChave(dados.diasRestantes));
  }

  // Marca um marco específico (ou todos >= diasRestantes, ao abrir boas-vindas) como já exibido para a data atual.
  function registrarMarcoExibido(plano, dataAlvoISO, marco, incluirMaiores) {
    if (!plano || !dataAlvoISO) return [];
    const lista = marcosExibidosParaAlvo(plano, dataAlvoISO).slice();
    const adicionar = function (m) {
      if (lista.indexOf(m) === -1) lista.push(m);
    };
    if (incluirMaiores) {
      MARCOS_CHAVE.forEach(function (m) {
        if (m >= marco) adicionar(m);
      });
    } else if (typeof marco === 'number') {
      adicionar(marco);
    }
    plano.contagemMarcosAlvo = dataAlvoISO;
    plano.contagemMarcosExibidos = lista;
    return lista;
  }

  function animarNumero(el, alvo, formatador, reduzirMovimento, duracao) {
    if (!el) return;
    if (reduzirMovimento || alvo <= 0 || typeof requestAnimationFrame !== 'function') {
      el.textContent = formatador(alvo);
      return;
    }
    const inicio = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    const totalMs = duracao || 520;
    function quadro(agora) {
      const t = Math.min(1, (agora - inicio) / totalMs);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = formatador(Math.round(alvo * eased));
      if (t < 1) requestAnimationFrame(quadro);
    }
    requestAnimationFrame(quadro);
  }

  function mensagemMotivacional(dados) {
    if (dados.passou) {
      return {
        faixa: 'passou',
        frase: 'Reorganizar a rota faz parte da aprovação. Atualize o alvo e siga no ritmo.',
        sub: 'Atualize a data da próxima prova para recalcular sua contagem e o ritmo do edital.'
      };
    }

    const semTopicos = dados.topicosTotal === 0;
    const editalFechado = !semTopicos && dados.topicosRestantes === 0;
    const pluralTop = dados.topicosRestantes === 1 ? '' : 's';
    const resumoRestantes = dados.topicosRestantes + ' tópico' + pluralTop + ' restante' + pluralTop;

    if (dados.ehHoje) {
      return {
        faixa: 'hoje',
        frase: 'Chegou o dia. Confie no que você construiu até aqui e faça a prova com calma.',
        sub: semTopicos
          ? 'Respire fundo, administre bem o tempo e comece pelas questões em que tem mais segurança.'
          : dados.topicosConcluidos + ' de ' + dados.topicosTotal + ' tópicos estudados no plano · foco, clareza e boa prova.'
      };
    }

    if (dados.diasRestantes <= 7) {
      return {
        faixa: 'semana_final',
        frase: 'Última semana: revise o que já consolidou, ataque seu caderno de erros e chegue descansado.',
        sub: semTopicos
          ? 'Evite abrir matérias novas do zero agora; priorize revisões curtas e questões da banca.'
          : editalFechado
            ? 'Todos os ' + dados.topicosTotal + ' tópicos concluídos · semana ideal para revisões leves e descanso.'
            : resumoRestantes + ' · nesta reta final, vale mais revisar os temas de maior incidência do que correr atrás de assunto novo.'
      };
    }

    if (dados.diasRestantes <= 21) {
      return {
        faixa: 'reta_final',
        frase: 'Reta final: priorize revisões, questões da banca e os assuntos que mais caem.',
        sub: semTopicos
          ? 'Foque no essencial (regra 80/20) e reserve os fins de semana para simulados.'
          : editalFechado
            ? 'Todos os ' + dados.topicosTotal + ' tópicos concluídos · excelente janela para simulados e revisão de erros.'
            : resumoRestantes + ' · foque nos tópicos de maior incidência e nas suas revisões pendentes.'
      };
    }

    if (editalFechado) {
      return {
        faixa: 'edital_fechado',
        frase: 'Edital fechado! Use esse tempo para lapidar revisões, caderno de erros e simulados.',
        sub: 'Todos os ' + dados.topicosTotal + ' tópicos do edital já concluídos · mantenha o ritmo até o dia da prova.'
      };
    }

    const resumoRitmo = semTopicos
      ? 'Adicione seus tópicos ou disciplinas para acompanhar o ritmo semanal até a prova.'
      : resumoRestantes + ' · ~' + dados.topicosPorSemana + ' tópico' + (dados.topicosPorSemana === 1 ? '' : 's') + ' por semana no seu ritmo atual.';

    if (dados.diasRestantes <= 60) {
      return {
        faixa: 'aceleracao',
        frase: 'Cada semana conta agora: combine avanço no edital com revisões e simulados de fim de semana.',
        sub: resumoRitmo
      };
    }

    if (dados.diasRestantes <= 120) {
      return {
        faixa: 'construcao',
        frase: 'Você não precisa dominar todo o edital hoje. Consistência diária vence qualquer sprint.',
        sub: resumoRitmo
      };
    }

    return {
      faixa: 'longo_prazo',
      frase: 'Você tem tempo para construir uma base sólida. Comece hoje e deixe o ritmo trabalhar a seu favor.',
      sub: resumoRitmo
    };
  }

  function fechar() {
    const existente = document.getElementById(OVERLAY_ID);
    if (!existente) return false;
    if (typeof existente._limpar === 'function') existente._limpar();
    existente.remove();
    return true;
  }

  function abrir(opcoes) {
    opcoes = opcoes || {};
    const state = opcoes.state;
    const D = opcoes.D;
    const dados = calcular(state, D, opcoes.hojeISO);
    if (!dados) return false;

    fechar();

    const modo = opcoes.modo === 'boas-vindas'
      ? 'boas-vindas'
      : opcoes.modo === 'marco' ? 'marco' : 'sob-demanda';
    const marcoInfo = modo === 'marco' ? (opcoes.marcoInfo || infoMarcoChave(dados.diasRestantes)) : null;
    const reduzirMovimento = Boolean(
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
    const focoAnterior = document.activeElement;

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.className = 'cp-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'cp-modal-titulo');

    const badgeConcurso = esc(dados.concurso) + ' · ' + esc(dados.mensal ? 'Previsão ' + dados.dataLabel.replace(' (previsão)', '') : 'Prova em ' + dados.dataLabel);
    const unidadeDias = dados.ehHoje
      ? 'é hoje!'
      : dados.passou
        ? (dados.diasPassados === 1 ? 'dia após a data prevista' : 'dias após a data prevista')
        : (dados.diasRestantes === 1 ? 'dia restante' : 'dias restantes');
    const tituloSub = modo === 'boas-vindas'
      ? 'Seu plano está pronto. Olha o caminho real até a sua prova:'
      : (modo === 'marco' && marcoInfo)
        ? marcoInfo.subtitulo
        : dados.passou
          ? 'A data cadastrada para esta prova já passou.'
          : 'Quanto tempo você ainda tem até a prova?';
    const seloDestaque = modo === 'boas-vindas'
      ? 'Plano iniciado'
      : (modo === 'marco' && marcoInfo) ? marcoInfo.selo : '';
    const ctaTexto = dados.passou
      ? 'Atualizar data da prova'
      : dados.ehHoje
        ? 'Boa prova!'
        : modo === 'boas-vindas' ? 'Começar a estudar hoje' : 'Começar a estudar agora';
    const semanasTexto = dados.diasRestantes > 0 && dados.semanasCompletas === 0
      ? '< 1 sem'
      : dados.semanasCompletas + ' sem';
    const labelMapa = dados.mensal
      ? 'Mapa visual até a previsão (' + dados.totalBlocosReais + ' dias no calendário)'
      : 'Mapa visual da sua contagem (' + dados.totalBlocosReais + ' dias no calendário)';

    const motivacao = mensagemMotivacional(dados);
    let corpoHtml = '';
    if (dados.passou) {
      corpoHtml =
        '<div class="cp-hero cp-hero-passou">' +
          '<div class="cp-hero-left">' +
            '<span class="cp-hero-num cp-mono">' + dados.diasPassados + '</span>' +
            '<span class="cp-hero-unit">' + esc(unidadeDias) + '</span>' +
          '</div>' +
          '<span class="cp-hero-note">Defina a nova data ou previsão para reativar a contagem visual em bloquinhos.</span>' +
        '</div>' +
        '<div class="cp-quote">' +
          '<p class="cp-quote-text">“' + esc(motivacao.frase) + '”</p>' +
          '<p class="cp-quote-sub">' + esc(motivacao.sub) + '</p>' +
        '</div>';
    } else {
      const notaOcultos = dados.blocosOcultos > 0
        ? '<p class="cp-blocks-note">Mostrando os primeiros ' + (dados.blocos.length - 1) + ' dias e o marco final da prova (+ ' + dados.blocosOcultos + ' dias intermediários).</p>'
        : '';

      corpoHtml =
        '<div class="cp-hero">' +
          '<div class="cp-hero-left">' +
            '<span class="cp-hero-num cp-mono" id="cp-val-dias">' + (dados.ehHoje ? 'Hoje' : '0') + '</span>' +
            '<span class="cp-hero-unit">' + esc(dados.ehHoje ? 'dia da prova' : unidadeDias) + '</span>' +
          '</div>' +
          '<span class="cp-hero-note">Cada bloquinho abaixo é um dia real do calendário até o seu exame.</span>' +
        '</div>' +
        '<div class="cp-metrics-grid">' +
          '<div class="cp-metric-pill">' +
            '<div class="cp-metric-val cp-mono" id="cp-val-horas">0 h</div>' +
            '<div class="cp-metric-lbl">Horas corridas</div>' +
          '</div>' +
          '<div class="cp-metric-pill">' +
            '<div class="cp-metric-val cp-mono" id="cp-val-estudo">' + (dados.horasEstudo === null ? '—' : '~0 h') + '</div>' +
            '<div class="cp-metric-lbl">' + (dados.horasEstudo === null ? 'Defina sua meta' : 'Horas de estudo') + '</div>' +
          '</div>' +
          '<div class="cp-metric-pill">' +
            '<div class="cp-metric-val cp-mono cp-metric-nowrap" id="cp-val-fds">' + dados.sabados + ' sáb · ' + dados.domingos + ' dom</div>' +
            '<div class="cp-metric-lbl">Fins de semana (simulados)</div>' +
          '</div>' +
          '<div class="cp-metric-pill">' +
            '<div class="cp-metric-val cp-mono" id="cp-val-semanas">' + esc(semanasTexto) + '</div>' +
            '<div class="cp-metric-lbl">Semanas restantes</div>' +
          '</div>' +
        '</div>' +
        '<div class="cp-calendar-section">' +
          '<div class="cp-calendar-top">' +
            '<span class="cp-calendar-label">' + esc(labelMapa) + '</span>' +
            '<div class="cp-legend">' +
              '<span class="cp-legend-item"><span class="cp-dot cp-dot-hoje"></span>Hoje</span>' +
              '<span class="cp-legend-item"><span class="cp-dot cp-dot-util"></span>Dia útil</span>' +
              '<span class="cp-legend-item"><span class="cp-dot cp-dot-fds"></span>Sáb/Dom</span>' +
              '<span class="cp-legend-item"><span class="cp-dot cp-dot-prova"></span>Dia da prova</span>' +
            '</div>' +
          '</div>' +
          '<div class="cp-blocks-scroll" tabindex="0" aria-label="Grade de dias até a prova">' +
            '<div class="cp-blocks-grid" id="cp-blocks-grid"></div>' +
          '</div>' +
          notaOcultos +
          '<div class="cp-hover-readout">' +
            '<span>Passe o mouse ou toque em um bloquinho para ver a data.</span>' +
            '<span class="cp-mono cp-hover-date" id="cp-hover-date">' + esc(dados.blocos[0] ? dados.blocos[0].titulo : '') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="cp-quote">' +
          '<p class="cp-quote-text">“' + esc(motivacao.frase) + '”</p>' +
          '<p class="cp-quote-sub">' + esc(motivacao.sub) + '</p>' +
        '</div>';
    }

    overlay.innerHTML =
      '<div class="cp-modal">' +
        '<div class="cp-header">' +
          '<div>' +
            '<div class="cp-badge-row">' +
              '<span class="cp-badge-concurso">' + badgeConcurso + '</span>' +
              (seloDestaque ? '<span class="cp-badge-welcome">' + esc(seloDestaque) + '</span>' : '') +
            '</div>' +
            '<p class="cp-subtitle" id="cp-modal-titulo">' + esc(tituloSub) + '</p>' +
          '</div>' +
          '<button type="button" class="cp-btn-close" id="cp-btn-fechar" aria-label="Fechar contagem regressiva">×</button>' +
        '</div>' +
        '<div class="cp-body">' + corpoHtml + '</div>' +
        '<div class="cp-footer">' +
          '<button type="button" class="cp-btn cp-btn-sec" id="cp-btn-editar">Editar data</button>' +
          '<button type="button" class="cp-btn cp-btn-pri" id="cp-btn-cta">' + esc(ctaTexto) + '</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    const grid = overlay.querySelector('#cp-blocks-grid');
    const hoverDateEl = overlay.querySelector('#cp-hover-date');
    if (grid && dados.blocos.length) {
      const frag = document.createDocumentFragment();
      dados.blocos.forEach(function (b, idx) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'cp-day-block' +
          (b.ehProva ? ' is-prova' : b.ehHoje ? ' is-hoje' : b.ehFds ? ' is-fds' : '');
        if (!reduzirMovimento) {
          el.style.animationDelay = Math.min(idx * 12, 850) + 'ms';
        } else {
          el.classList.add('sem-animacao');
        }
        el.textContent = b.rotulo;
        el.title = b.titulo;
        el.setAttribute('aria-label', b.titulo);
        const mostrarInfo = function () {
          if (hoverDateEl) hoverDateEl.textContent = b.titulo;
          grid.querySelectorAll('.cp-day-block.is-ativo').forEach(function (x) { x.classList.remove('is-ativo'); });
          el.classList.add('is-ativo');
        };
        el.addEventListener('mouseenter', mostrarInfo);
        el.addEventListener('focus', mostrarInfo);
        el.addEventListener('click', mostrarInfo);
        frag.appendChild(el);
      });
      grid.appendChild(frag);
    }

    if (!dados.passou) {
      if (!dados.ehHoje) {
        animarNumero(overlay.querySelector('#cp-val-dias'), dados.diasRestantes, function (v) { return String(v); }, reduzirMovimento);
      }
      animarNumero(overlay.querySelector('#cp-val-horas'), dados.horasCorridas, function (v) { return v.toLocaleString('pt-BR') + ' h'; }, reduzirMovimento);
      if (dados.horasEstudo !== null) {
        animarNumero(overlay.querySelector('#cp-val-estudo'), dados.horasEstudo, function (v) { return '~' + v.toLocaleString('pt-BR') + ' h'; }, reduzirMovimento);
      }
      if (dados.semanasCompletas > 0) {
        animarNumero(overlay.querySelector('#cp-val-semanas'), dados.semanasCompletas, function (v) { return v + ' sem'; }, reduzirMovimento);
      }
    }

    const onKeyDown = function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        encerrar();
        return;
      }
      if (e.key !== 'Tab') return;
      const focaveis = Array.from(overlay.querySelectorAll('button:not([disabled]), [tabindex="0"]'))
        .filter(function (el) { return el.offsetParent !== null; });
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };

    const encerrar = function (silencioso) {
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      if (!silencioso && focoAnterior && document.contains(focoAnterior) && typeof focoAnterior.focus === 'function') {
        focoAnterior.focus();
      }
      if (!silencioso && typeof opcoes.aoFechar === 'function') opcoes.aoFechar();
    };
    overlay._limpar = function () {
      document.removeEventListener('keydown', onKeyDown);
    };

    document.addEventListener('keydown', onKeyDown);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) encerrar();
    });
    const btnFechar = overlay.querySelector('#cp-btn-fechar');
    const btnEditar = overlay.querySelector('#cp-btn-editar');
    const btnCta = overlay.querySelector('#cp-btn-cta');

    if (btnFechar) btnFechar.addEventListener('click', function () { encerrar(); });
    if (btnEditar) btnEditar.addEventListener('click', function () {
      encerrar(true);
      if (typeof opcoes.aoEditarData === 'function') opcoes.aoEditarData();
    });
    if (btnCta) btnCta.addEventListener('click', function () {
      encerrar(true);
      if (dados.passou) {
        if (typeof opcoes.aoEditarData === 'function') opcoes.aoEditarData();
      } else if (typeof opcoes.aoComecarEstudar === 'function') {
        opcoes.aoComecarEstudar();
      }
    });

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { overlay.classList.add('open'); });
    } else {
      overlay.classList.add('open');
    }
    if (btnCta && typeof btnCta.focus === 'function') {
      setTimeout(function () { if (document.contains(btnCta)) btnCta.focus(); }, 40);
    }

    return true;
  }

  window.ContagemProva = {
    calcular: calcular,
    mensagemMotivacional: mensagemMotivacional,
    deveAbrirBoasVindas: deveAbrirBoasVindas,
    detectarMarcoAutomatico: detectarMarcoAutomatico,
    registrarMarcoExibido: registrarMarcoExibido,
    infoMarcoChave: infoMarcoChave,
    abrir: abrir,
    fechar: fechar,
    MARCOS_CHAVE: MARCOS_CHAVE,
    MAX_BLOCOS_DOM: MAX_BLOCOS_DOM
  };
})();
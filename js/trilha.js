/* Links pessoais usam a persistência existente de cada plano. */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const _cacheUrlSegura = new Map();
  function urlSegura(s) {
    if (typeof s !== 'string' || !s) return '';
    const cached = _cacheUrlSegura.get(s);
    if (cached !== undefined) return cached;
    let res = '';
    try { const u = new URL(s); res = /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch (_) { res = ''; }
    if (_cacheUrlSegura.size > 3000) _cacheUrlSegura.clear();
    _cacheUrlSegura.set(s, res);
    return res;
  }
  function formatarTempoYoutube(segundos) {
    const total = Math.max(0, Math.round(Number(segundos) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
  }
  function parseParametroTempo(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return 0;
    if (/^\d+$/.test(s)) return Number(s);
    if (/^\d+s$/.test(s)) return Number(s.slice(0, -1));
    const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (m && (m[1] || m[2] || m[3])) {
      return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
    }
    return 0;
  }
  function extrairInicioUrl(url) {
    try {
      const u = new URL(url);
      const raw = u.searchParams.get('t') || u.searchParams.get('start') || ((u.hash || '').match(/t=([0-9hms]+)/i) || [])[1] || '';
      const seg = parseParametroTempo(raw);
      return seg > 0 ? { segundos: seg, texto: formatarTempoYoutube(seg) } : null;
    } catch (_) { return null; }
  }
  function analisarTituloVideo(titulo) {
    const bruto = String(titulo || '').trim();
    if (!bruto) return { tituloLimpo: '', duracaoSegundos: 0, duracaoTexto: '' };
    let limpo = bruto;
    let duracaoSegundos = 0;
    let duracaoTexto = '';
    const mParenCom = limpo.match(/\(([^()]*?),\s*(\d+(?:[.,]\d+)?)\s*min\)/i);
    const mParenSo = !mParenCom && limpo.match(/\(\s*(\d+(?:[.,]\d+)?)\s*min\s*\)/i);
    const mSolto = !mParenCom && !mParenSo && limpo.match(/(?:^|[\s·\-–|])(\d+(?:[.,]\d+)?)\s*min\b/i);
    if (mParenCom) {
      const mins = parseFloat(mParenCom[2].replace(',', '.'));
      if (Number.isFinite(mins) && mins > 0) {
        duracaoSegundos = Math.round(mins * 60);
        duracaoTexto = formatarTempoYoutube(duracaoSegundos);
        limpo = limpo.replace(mParenCom[0], '(' + mParenCom[1].trim() + ')');
      }
    } else if (mParenSo) {
      const mins = parseFloat(mParenSo[1].replace(',', '.'));
      if (Number.isFinite(mins) && mins > 0) {
        duracaoSegundos = Math.round(mins * 60);
        duracaoTexto = formatarTempoYoutube(duracaoSegundos);
        limpo = limpo.replace(mParenSo[0], '');
      }
    } else if (mSolto) {
      const mins = parseFloat(mSolto[1].replace(',', '.'));
      if (Number.isFinite(mins) && mins > 0) {
        duracaoSegundos = Math.round(mins * 60);
        duracaoTexto = formatarTempoYoutube(duracaoSegundos);
        limpo = limpo.replace(mSolto[0], ' ');
      }
    }
    limpo = limpo.replace(/\s{2,}/g, ' ').replace(/\s+([·,\-–])/g, ' $1').trim();
    return { tituloLimpo: limpo || bruto, duracaoSegundos, duracaoTexto };
  }
  const _cacheInfoVideo = new Map();
  function infoVideo(url, titulo, opcoes) {
    const bloquearEmbed = !!(opcoes && (opcoes.embeddable === false || opcoes.abrirExterno === true || opcoes.somenteExterno === true));
    const chave = String(url || '') + '\u0000' + String(titulo || '');
    let res = _cacheInfoVideo.get(chave);
    if (!res) {
      const segura = urlSegura(url);
      const metaTitulo = analisarTituloVideo(titulo);
      const base = {
        provider: '', id: '', thumb: '', embedUrl: '',
        inicioSegundos: 0, inicioTexto: '',
        duracaoSegundos: metaTitulo.duracaoSegundos,
        duracaoTexto: metaTitulo.duracaoTexto,
        tituloLimpo: metaTitulo.tituloLimpo
      };
      if (!segura) {
        res = base;
      } else {
        const inicio = extrairInicioUrl(segura);
        if (inicio) {
          base.inicioSegundos = inicio.segundos;
          base.inicioTexto = inicio.texto;
        }
        try {
          const u = new URL(segura);
          const host = u.hostname.replace(/^www\./, '').toLowerCase();
          let ytId = '';
          if (host === 'youtu.be') {
            ytId = (u.pathname.split('/').filter(Boolean)[0] || '').trim();
          } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
            if (u.pathname === '/watch') ytId = (u.searchParams.get('v') || '').trim();
            else {
              const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
              if (m) ytId = m[1];
            }
          }
          if (/^[\w-]{11}$/.test(ytId)) {
            const startParam = base.inicioSegundos > 0 ? '&start=' + base.inicioSegundos : '';
            res = Object.assign(base, {
              provider: 'youtube',
              id: ytId,
              thumb: 'https://i.ytimg.com/vi/' + ytId + '/mqdefault.jpg',
              embedUrl: 'https://www.youtube-nocookie.com/embed/' + ytId + '?rel=0&modestbranding=1' + startParam
            });
          } else if (host === 'vimeo.com' || host === 'player.vimeo.com') {
            const mv = u.pathname.match(/\/(?:video\/)?(\d{6,12})/);
            if (mv) {
              const hashT = base.inicioSegundos > 0 ? '#t=' + base.inicioSegundos + 's' : '';
              res = Object.assign(base, {
                provider: 'vimeo',
                id: mv[1],
                thumb: '',
                embedUrl: 'https://player.vimeo.com/video/' + mv[1] + hashT
              });
            }
          }
        } catch (_) {}
        if (!res) res = Object.assign(base, { provider: 'externo' });
      }
      if (_cacheInfoVideo.size > 2000) _cacheInfoVideo.clear();
      _cacheInfoVideo.set(chave, res);
    }
    return bloquearEmbed && res.embedUrl ? Object.assign({}, res, { embedUrl: '' }) : res;
  }
  const _cacheProvedor = new Map();
  function provedor(link) {
    if (!link || link.formato === 'video_comentado') return '';
    const uStr = link.url;
    if (typeof uStr !== 'string' || !uStr) return '';
    const cached = _cacheProvedor.get(uStr);
    if (cached !== undefined) return cached;
    let res = '';
    try {
      const u = new URL(uStr);
      if (u.protocol === 'https:') {
        if (u.hostname === 'questoes.grancursosonline.com.br') res = 'gran';
        else if (u.hostname === 'www.qconcursos.com' || u.hostname === 'qconcursos.com') res = 'qconcursos';
        else if (u.hostname === 'www.tecconcursos.com.br' || u.hostname === 'tecconcursos.com.br') res = 'tec';
      }
    } catch (_) {}
    if (_cacheProvedor.size > 3000) _cacheProvedor.clear();
    _cacheProvedor.set(uStr, res);
    return res;
  }
  function rotuloLink(link) {
    try { const u = new URL(link.url); if (u.hostname === 'questoes.grancursosonline.com.br') return u.pathname.replace(/\/$/,'') === '/questoes' ? (link.semResultadosNoRecorte ? 'Consultar no Gran' : 'Resolver no Gran') : 'Ver catálogo no Gran'; } catch (_) {}
    if (provedor(link) === 'tec') return 'Resolver no TEC';
    if (provedor(link) === 'qconcursos') return 'Resolver no Qconcursos';
    return link.nome;
  }
  function dicaLink(link) {
    const p = provedor(link), nome = {gran:'Gran', qconcursos:'Qconcursos', tec:'TEC Concursos'}[p];
    const catalogo = p === 'gran' && new URL(link.url).pathname.replace(/\/$/,'') !== '/questoes';
    const texto = nome && !catalogo ? 'Resolva as questões desse assunto no ' + nome : rotuloLink(link);
    return texto + (link.aviso ? ' — ' + link.aviso : '');
  }
  let impressao = [];
  if (window.addEventListener) window.addEventListener('beforeprint', () => { impressao = Array.from(document.querySelectorAll('.caderno details')); impressao.forEach(d => { d.dataset.abertoAntesImprimir = String(d.open); d.open = true; }); });
  if (window.addEventListener) window.addEventListener('afterprint', () => { impressao.forEach(d => { d.open = d.dataset.abertoAntesImprimir === 'true'; delete d.dataset.abertoAntesImprimir; }); impressao = []; });
  const banca = '982,92';
  let edicaoPlano = null;
  const disciplinasAbertas = new Map();
  const chaveCaderno = s => s.cadernoConsulta ? '' : (s.planoAtivoId || s.plano && s.plano.concurso || '');
  const origemCompativel = (s, id) => !s.plano.origemEditalId || s.plano.origemEditalId === id;
  const ehTrf2 = state => /(?:trf\s*2|carreira\s+trf\b)/i.test(state.plano && state.plano.concurso || '') && /t[eé]cnico/i.test(state.plano.concurso || '') && /administrativ/i.test(state.plano.concurso || '') && (origemCompativel(state,'carreira-trf2-tjaa-2024') || /^carreira\s+trf\b/i.test(state.plano.concurso));
  const ehTJSP = s => /tjsp/.test(normal(s.plano && s.plano.concurso)) && /escrevente/.test(normal(s.plano.concurso)) && /2026/.test(s.plano.concurso) && origemCompativel(s,'edt-mqifhb2v-yh9ym');
  const ehTRT4 = s => /trt4/.test(normal(s.plano && s.plano.concurso)) && /tecnico/.test(normal(s.plano.concurso)) && /administrativ/.test(normal(s.plano.concurso)) && !/policia/.test(normal(s.plano.concurso)) && /2026/.test(s.plano.concurso) && origemCompativel(s,'edt-mqhyvmmq-v1pj6');
  const ehTRT4Analista = s => /trt4/.test(normal(s.plano && s.plano.concurso)) && /analistajudiciarioareajudiciaria(?:edital)?2026$/.test(normal(s.plano.concurso)) && origemCompativel(s,'edital-trt4-analista-judiciaria-2026');
  const ehIFFAnalista = s => /iff/.test(normal(s.plano && s.plano.concurso)) && /analistaemeducacao.*gestaopublica/.test(normal(s.plano.concurso)) && /2026/.test(s.plano.concurso) && origemCompativel(s,'edital-iff-analista-gestao-publica-2026');
  const ehIFFTecnico = s => /iff/.test(normal(s.plano && s.plano.concurso)) && /tecnicoemeducacao.*administrativa/.test(normal(s.plano.concurso)) && /2026/.test(s.plano.concurso) && origemCompativel(s,'edital-iff-tecnico-administrativa-2026');
  const bancasCaderno = s => ehIFFAnalista(s) || ehIFFTecnico(s) ? '982' : ehTRT4(s) || ehTRT4Analista(s) ? '92' : ehTJSP(s) ? '252,982,102' : '982,92';
  const rotuloBancas = s => ehIFFAnalista(s) || ehIFFTecnico(s) ? 'Instituto AOCP' : ehTRT4(s) || ehTRT4Analista(s) ? 'FCC' : ehTJSP(s) ? 'Vunesp + AOCP + FGV' : 'AOCP + FCC';
  function rotuloFiltroGran(state,t) {
    const ls=t.vinculos && t.vinculos.links || [];
    if(ls.some(l=>l.semResultadosNoRecorte)) return 'Sem questões no recorte selecionado';
    if(ls.some(l=>l.verificadoEm)) {
      if(ls.some(l=>l.coberturaParcial)) return 'Filtro parcial do Gran';
      return ls.some(l=>l.filtroAmplo) ? 'Filtro amplo do Gran' : 'Filtro específico do Gran';
    }
    return ehTJSP(state) ? 'Filtro amplo do Gran' : 'Filtro do Gran';
  }
  function conteudoLink(l) {
    if (/^https:\/\/questoes\.grancursosonline\.com\.br\//.test(l.url || '')) return '<img class="gran-logo" src="assets/ferramentas/logo-gran-questoes.webp" alt="" aria-hidden="true"><span class="gran-texto">' + esc(rotuloLink(l)) + ' ↗</span>';
    try { if (['www.tecconcursos.com.br','tecconcursos.com.br'].includes(new URL(l.url).hostname)) return '<img class="tec-logo" src="assets/ferramentas/logo-tec-concursos.png" alt="" aria-hidden="true">'; } catch (_) {}
    if (provedor(l) === 'qconcursos') return '<img class="qconcursos-logo" src="assets/ferramentas/logo-qconcursos.svg" alt="" aria-hidden="true">';
    return esc(rotuloLink(l)) + ' ↗';
  }
  function classeLink(l) {
    if (/^https:\/\/questoes\.grancursosonline\.com\.br\//.test(l.url || '')) return 'gran-link banco-logo-link';
    try { if (['www.tecconcursos.com.br','tecconcursos.com.br'].includes(new URL(l.url).hostname)) return 'tec-link banco-logo-link'; } catch (_) {}
    if (provedor(l) === 'qconcursos') return 'qconcursos-link banco-logo-link';
    return '';
  }
  const _cacheIndiceVinculos = typeof WeakMap === 'function' ? new WeakMap() : null;
  function indiceVinculosPorNome(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (_cacheIndiceVinculos && _cacheIndiceVinculos.has(obj)) return _cacheIndiceVinculos.get(obj);
    const map = new Map();
    const entries = Object.entries(obj);
    for (let i = 0; i < entries.length; i++) {
      const pair = entries[i];
      const v = pair[1];
      if (!v) continue;
      const k = normal(v.nome);
      let arr = map.get(k);
      if (!arr) { arr = []; map.set(k, arr); }
      arr.push(pair);
    }
    if (_cacheIndiceVinculos) _cacheIndiceVinculos.set(obj, map);
    return map;
  }
  function grupos(state) {
    const caderno = ehIFFAnalista(state) ? 'TrilhaVinculosIFFAnalista' : ehIFFTecnico(state) ? 'TrilhaVinculosIFFTecnico' : ehTRT4Analista(state) ? 'TrilhaVinculosTRT4Analista' : ehTRT4(state) ? 'TrilhaVinculosTRT4' : ehTJSP(state) ? 'TrilhaVinculosTJSP' : ehTrf2(state) ? 'TrilhaVinculosTRF2' : '';
    const porOrigem = {
      'carreira-trf2-tjaa-2024': 'TrilhaVinculosTRF2',
      'edital-iff-analista-gestao-publica-2026': 'TrilhaVinculosIFFAnalista',
      'edital-iff-tecnico-administrativa-2026': 'TrilhaVinculosIFFTecnico',
    };
    const mapa = state.plano && state.plano.mapaEdital || {};
    const salvasPorId = new Map();
    (state.cadernoDisciplinasSalvas || []).forEach(x => { if (x && x.id) salvasPorId.set(x.id, x); });
    const porNormDisc = new Map();
    const porChaveGrupo = new Map();
    const gs = (state.disciplinas || []).filter(d => !d.removidoDoEdital).map(d => {
      const ds = salvasPorId.get(d.id);
      const dsTops = ds && ds.topicos ? new Map(ds.topicos.map(x => [x.id, normal(x.nome)])) : null;
      const porChaveTop = new Map();
      const porNormTop = new Map();
      const normDisc = normal(d.nome);
      const topicos = (d.topicos || []).filter(t => !t.removidoDoEdital).map(t => {
        const nomeTop = t.nome || t.titulo || t.id;
        const normTop = normal(t.nome || t.titulo);
        const chave = (state.cadernoEstruturaId ? 'base:' + state.cadernoEstruturaId + ':' : 'plano:') + d.id + ':' + t.id;
        const alternativas = [chave, 'plano:' + d.id + ':' + t.id, d.id + ':' + t.id];
        const discLocal = (mapa.disciplinas || {})[d.id], topLocal = (mapa.topicos || {})[d.id + ':' + t.id];
        if (discLocal && topLocal) alternativas.push('plano:' + discLocal + ':' + topLocal);
        if (dsTops && dsTops.get(t.id) === normal(t.nome)) alternativas.push('plano:' + d.id + ':' + t.id);
        const cadernos = caderno ? [caderno] : (t.editalOrigemIds || []).map(id => porOrigem[id]).filter(Boolean);
        let banco = undefined, matches = [];
        for (let i = 0; i < cadernos.length; i++) {
          const nome = cadernos[i];
          const idx = indiceVinculosPorNome(window[nome]);
          const found = idx && idx.get(normTop);
          if (found && found.length) { banco = nome; matches = found; break; }
        }
        const q = matches.length === 1 && window.CadernoQconcursos && (window.CadernoQconcursos.cadernos[banco] || {})[matches[0][0]];
        const tec = matches.length === 1 && window.CadernoTEC && (window.CadernoTEC.cadernos[banco] || {})[matches[0][0]];
        const item = { chave, alternativas: Array.from(new Set(alternativas)), nome: nomeTop, _norm: normTop, banco, vinculos: matches.length === 1 ? matches[0][1] : null, qconcursos: q && normal(q.nome) === normTop ? q : null, tec: tec && normal(tec.nome) === normTop ? tec : null };
        for (let a = 0; a < item.alternativas.length; a++) {
          if (!porChaveTop.has(item.alternativas[a])) porChaveTop.set(item.alternativas[a], item);
        }
        if (normTop && !porNormTop.has(normTop)) porNormTop.set(normTop, item);
        return item;
      });
      const grupoObj = { nome: d.nome, _norm: normDisc, topicos };
      Object.defineProperty(grupoObj, '_idx', { value: { porChaveTop, porNormTop }, enumerable: false });
      if (normDisc && !porNormDisc.has(normDisc)) porNormDisc.set(normDisc, grupoObj);
      for (const k of porChaveTop.keys()) {
        if (!porChaveGrupo.has(k)) porChaveGrupo.set(k, grupoObj);
      }
      return grupoObj;
    });
    const temBancaFixa = !!(state && state.plano && (ehTrf2(state) || ehTJSP(state) || ehTRT4(state) || ehTRT4Analista(state) || ehIFFAnalista(state) || ehIFFTecnico(state)));
    Object.defineProperty(gs, '_idx', {
      value: {
        porNormDisc,
        porChaveGrupo,
        ehTrf2: ehTrf2(state),
        temBancaFixa,
        rotuloBancas: temBancaFixa ? rotuloBancas(state) : ''
      },
      enumerable: false
    });
    return gs;
  }
  function padrao(t, state) {
    let ref = t.referencia;
    if (!ref && /(?:trf\s*2|carreira\s+trf\b)/i.test(state.plano && state.plano.concurso || '') && /t[eé]cnico/i.test(state.plano.concurso)) {
      const matches = (window.TrilhaReferencia || []).flatMap(d => d.topics).filter(x => normal(x.name) === normal(t.nome));
      if (matches.length === 1) ref = matches[0];
    }
    if (!ref) return null;
    if (ref.code == null) return { id: 'referencia', nome: 'Ver catálogo no Gran', url: ref.catalog, aviso: 'Sem código específico verificado; abre o catálogo, não um filtro.' };
    return { id: 'referencia', nome: 'Resolver no Gran', url: 'https://questoes.grancursosonline.com.br/questoes?desatualizada=0&anulada=0&assunto=' + encodeURIComponent(ref.code) + (banca ? '&banca=' + encodeURIComponent(banca) : '') + '&anos=2017,2018,2019,2020,2021,2022,2023,2024,2025,2026&nivel=1', aviso: ref.exact ? 'Correspondência específica indicada no arquivo' : 'Categoria ampla: pode incluir outros assuntos' };
  }
  function defaults(state,t) {
    const gran = t.vinculos ? t.vinculos.links.map((l,i) => {
      const u = new URL(l.url); u.searchParams.set('banca', t.banco?.startsWith('TrilhaVinculosIFF') ? '982' : bancasCaderno(state));
      return {id:'referencia-' + t.chave + '-' + i,nome:(l.code == null && !l.filtroAmplo ? 'Ver catálogo: ' : 'Resolver: ') + l.nome,url:u.href,semResultadosNoRecorte:!!l.semResultadosNoRecorte,aviso:l.aviso || (l.code == null && !l.filtroAmplo ? 'Catálogo; sem filtro específico' : l.exact ? '' : 'Categoria ampla')};
    }) : [padrao(t,state)].filter(Boolean);
    return gran.concat(defaultsPlataformasExtras(t));
  }
  function defaultsPlataformasExtras(t, tocados) {
    const extras = [];
    if (!tocados || !tocados.has('qconcursos')) {
      const categoria = t.qconcursos && window.CadernoQconcursos && window.CadernoQconcursos.categorias[t.qconcursos.categoria];
      if (categoria && urlSegura(categoria.url)) {
        extras.push({id:'qconcursos-' + t.chave,nome:categoria.nome,url:categoria.url,provedorOriginal:'qconcursos',aviso:'Categoria: ' + categoria.nome + '. ' + (t.qconcursos.cobertura === 'assunto' ? '' : 'Recorte relacionado: confira as partes do subtópico contempladas. ') + 'Todas as bancas e anos.'});
      }
    }
    if (!tocados || !tocados.has('tec')) {
      const assuntosTEC = t.tec && window.CadernoTEC && t.tec.assuntos.map(id => window.CadernoTEC.assuntos[id]);
      if (assuntosTEC && assuntosTEC.length && assuntosTEC.every(Boolean)) {
        const url = new URL('https://www.tecconcursos.com.br/questoes/filtrar');
        url.searchParams.set('formato','OBJETIVA');
        t.tec.assuntos.forEach((id,i) => { url.searchParams.set('f['+i+'].tipo','ASSUNTO'); url.searchParams.set('f['+i+'].id',id); });
        const nomes = assuntosTEC.map(a => a.nome).join('; ');
        extras.push({id:'tec-' + t.chave,nome:nomes,url:url.href,provedorOriginal:'tec',aviso:'Assuntos: ' + nomes + '. ' + (t.tec.cobertura === 'assunto' ? '' : 'Recorte relacionado: confira o conteúdo contemplado. ') + 'Questões objetivas, todas as bancas e anos.'});
      }
    }
    return extras;
  }
  function temDefaults(state, t) {
    if (t.vinculos && t.vinculos.links && t.vinculos.links.length) return true;
    if (t.qconcursos && window.CadernoQconcursos && window.CadernoQconcursos.categorias[t.qconcursos.categoria]) return true;
    if (t.tec && window.CadernoTEC && t.tec.assuntos && t.tec.assuntos.length && t.tec.assuntos.every(id => !!window.CadernoTEC.assuntos[id])) return true;
    return !!padrao(t, state);
  }
  function links(state, t, ehTrf2Flag) {
    // A lista pode ser editada no lugar sem mudar de tamanho. A ordem das chaves
    // legadas e atuais precisa continuar sendo a da lista do aluno.
    const chavesAceitas = new Set([t.chave].concat(t.alternativas || []));
    let pessoais = (state.links || []).filter(l => l.tipo === 'trilha' && chavesAceitas.has(l.topicoChave));
    // Preserva os links pessoais da antiga seção de referência quando o tópico
    // tem correspondência única, sem duplicar disciplinas fora do edital.
    const isTrf2 = typeof ehTrf2Flag === 'boolean' ? ehTrf2Flag : ehTrf2(state);
    if (!pessoais.length && isTrf2) {
      const normT = t._norm || normal(t.nome);
      const chaves = [];
      (window.TrilhaReferencia || []).forEach((d, i) => d.topics.forEach((r, j) => { if (normal(r.name) === normT) chaves.push('ref:trf2-2024:' + i + ':' + j); }));
      if (chaves.length === 1) pessoais = (state.links || []).filter(l => l.tipo === 'trilha' && l.topicoChave === chaves[0]);
    }
    let lista;
    if (pessoais.length) {
      // Novas plataformas chegam também a quem tem links pessoais. A edição
      // ou remoção explícita de um provedor impede a restauração do seu padrão.
      const tocados = new Set(pessoais.map(l => l.provedorOriginal || provedor(l)));
      const novos = defaultsPlataformasExtras(t, tocados);
      lista = pessoais.map(l => Object.assign({},l,{pessoal:true,semResultadosNoRecorte:false})).concat(novos);
    } else {
      lista = defaults(state, t);
    }
    return lista.filter(l => !l.oculto).sort((a, b) => Number(!!b.principal) - Number(!!a.principal));
  }
  function renderAcessos(t, ls) {
    const plataformasLinks = [];
    const videosLinks = [];
    ls.forEach(l => {
      if (l && l.formato === 'video_comentado') videosLinks.push(l);
      else plataformasLinks.push(l);
    });

    const renderPlataformaItem = (l) => {
      const segura = urlSegura(l.url);
      const controle = segura
        ? '<a class="' + classeLink(l) + '" href="' + esc(segura) + '" target="_blank" rel="noopener noreferrer" title="' + esc(dicaLink(l)) + '" aria-label="' + esc(dicaLink(l) + ': ' + t.nome) + '">' + conteudoLink(l) + '</a>'
        : '<span>Link inválido</span>';
      return '<div class="trilha-link">' + controle + '<button class="botao-mini botao-quieto" data-trilha-editar="' + esc(t.chave) + '" data-link="' + esc(l.id) + '">Editar link</button></div>';
    };

    const granLinks = plataformasLinks.filter(l => provedor(l) === 'gran');
    const qcLinks = plataformasLinks.filter(l => provedor(l) === 'qconcursos');
    const tecLinks = plataformasLinks.filter(l => provedor(l) === 'tec');
    const outrosLinks = plataformasLinks.filter(l => !['gran', 'qconcursos', 'tec'].includes(provedor(l)));

    const pendenteQc = t.vinculos && !t.qconcursos && !qcLinks.length;
    const pendenteTEC = window.CadernoTEC && t.vinculos && !t.tec && !tecLinks.length;

    const itensPlataformas = []
      .concat(granLinks.map(renderPlataformaItem))
      .concat(qcLinks.length ? qcLinks.map(renderPlataformaItem) : (pendenteQc ? ['<span class="banco-logo-link banco-pendente" role="img" title="Qconcursos: filtro deste subtópico ainda não verificado" aria-label="Qconcursos: filtro deste subtópico ainda não verificado"><img class="qconcursos-logo" src="assets/ferramentas/logo-qconcursos.svg" alt="" aria-hidden="true"></span>'] : []))
      .concat(tecLinks.length ? tecLinks.map(renderPlataformaItem) : (pendenteTEC ? ['<span class="banco-logo-link banco-pendente" role="img" title="TEC Concursos: filtro deste subtópico ainda não verificado" aria-label="TEC Concursos: filtro deste subtópico ainda não verificado"><img class="tec-logo" src="assets/ferramentas/logo-tec-concursos.png" alt="" aria-hidden="true"></span>'] : []))
      .concat(outrosLinks.map(renderPlataformaItem));

    const itensVideos = videosLinks.map(l => {
      const segura = urlSegura(l.url);
      let controle = '<span>Link inválido</span>';
      if (segura) {
        const info = infoVideo(segura, l.nome || '', l);
        const titulo = info.tituloLimpo || l.nome || 'Vídeo de questões comentadas';
        const partesTempo = [];
        if (info.inicioTexto) partesTempo.push('Começar em ' + info.inicioTexto);
        if (info.duracaoTexto) partesTempo.push('Duração ' + info.duracaoTexto);
        const tempoMeta = partesTempo.join(' · ');
        const dica = titulo + (tempoMeta ? ' (' + tempoMeta + ')' : '');
        const rotuloA11y = 'Assistir vídeo comentado: ' + titulo + (tempoMeta ? ' — ' + tempoMeta : '') + ' (' + t.nome + ')';
        const badgeTexto = info.inicioTexto ? info.inicioTexto : info.duracaoTexto;
        const badgeHtml = badgeTexto
          ? '<span class="caderno-video-tempo' + (info.inicioTexto ? ' is-start' : '') + '" aria-hidden="true">' + esc(info.inicioTexto ? '▶ ' + badgeTexto : badgeTexto) + '</span>'
          : '';
        const inner = (info.thumb ? '<img class="caderno-video-thumb" src="' + esc(info.thumb) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
          '<span class="caderno-video-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>' +
          badgeHtml;
        controle = info.embedUrl
          ? '<button type="button" class="caderno-video-mini" data-trilha-video-url="' + esc(segura) + '" data-trilha-video-embed="' + esc(info.embedUrl) + '" data-trilha-video-titulo="' + esc(titulo) + '" data-trilha-video-topico="' + esc(t.nome) + '" data-trilha-video-tempo="' + esc(tempoMeta) + '" title="' + esc(dica) + '" aria-label="' + esc(rotuloA11y) + '">' + inner + '</button>'
          : '<a class="caderno-video-mini" href="' + esc(segura) + '" target="_blank" rel="noopener noreferrer" title="' + esc(dica) + '" aria-label="' + esc(rotuloA11y) + '">' + inner + '</a>';
      }
      return '<div class="trilha-link is-video-mini">' + controle + '<button class="botao-mini botao-quieto" data-trilha-editar="' + esc(t.chave) + '" data-link="' + esc(l.id) + '">Editar link</button></div>';
    });

    const platHtml = itensPlataformas.length ? '<div class="caderno-acessos-plataformas">' + itensPlataformas.join('') + '</div>' : '';
    const divHtml = (itensPlataformas.length && itensVideos.length) ? '<span class="caderno-acessos-divisoria" aria-hidden="true"></span>' : '';
    const vidHtml = itensVideos.length ? '<div class="caderno-acessos-videos">' + itensVideos.join('') + '</div>' : '';
    return platHtml + divHtml + vidHtml;
  }
  function render(state) {
    if (!state.plano) return '<h1>Caderno de questões</h1><div class="card"><p>Escolha um plano para organizar seus cadernos.</p><a href="#planos">Escolher plano</a></div>';
    const gs = grupos(state);
    const disponivel = gs.some(g => g.topicos.some(t => defaults(state,t).length)) || (state.links || []).some(l => l.tipo === 'trilha');
    if (!disponivel) return '<section class="caderno-indisponivel" role="status"><div class="card caderno-aviso"><h1>Caderno de questões indisponível</h1><p class="sub">' + esc(state.plano.concurso) + '</p><p>Ainda não temos um caderno de questões para este plano.</p><p>Entre em contato se desejar solicitar a criação deste caderno.</p><div class="compact-actions"><button type="button" data-caderno-contato>Entrar em contato</button><a class="botao botao-secundario" href="#planos">Voltar aos planos</a></div></div></section>';
    const total = gs.reduce((n,g) => n + g.topicos.length, 0);
    return '<div class="caderno' + (edicaoPlano && edicaoPlano === chaveCaderno(state) ? ' editando' : '') + '"><header class="caderno-capa">' + (state.plano.foto ? '<img class="caderno-logo" src="' + esc(state.plano.foto) + '" alt="Imagem do órgão do plano" onerror="this.hidden=true">' : '') + '<div class="caderno-capa-texto"><h1>Caderno de questões por subtópico</h1><p>' + esc(state.plano.concurso) + '</p><p>' + gs.length + ' disciplinas · ' + total + ' subtópicos' + (ehTrf2(state) ? ' · Gran: anos 2017–2026' : ehTJSP(state) ? ' · referência do plano: edital 2026' : '') + '</p></div></header>' +
      '<div class="caderno-layout"><aside class="caderno-indice"><h2>Disciplinas</h2>' + gs.map((g,i) => '<button type="button" data-caderno-ir="' + i + '">' + esc(g.nome) + '<small>' + g.topicos.length + '</small></button>').join('') + '</aside><div class="caderno-corpo">' +
      '<section class="card caderno-intro"><strong>Como usar</strong><p>Abra as questões de cada subtópico. Em <b>Editar caderno</b>, adicione links do NotebookLM ou de outras plataformas.</p><p>Passe o mouse nas logos para identificar a plataforma e o recorte. No celular, toque na logo para abrir. TEC e Qconcursos abrem por assunto; banca, período e outros critérios podem ser ajustados na plataforma.</p>' +
      (state.cadernoConsulta ? '<p>Para salvar seus links, inicie este plano.</p>' : '') + '</section>' +
      '<div class="card caderno-controles"><input id="trilha-busca" type="search" aria-label="Buscar disciplina ou subtópico" placeholder="Buscar disciplina ou subtópico…">' +
      (ehTrf2(state) || ehTJSP(state) || ehTRT4(state) || ehTRT4Analista(state) || ehIFFAnalista(state) || ehIFFTecnico(state) ? '<span class="caderno-banca-fixa">Gran: <strong>' + rotuloBancas(state) + '</strong> · TEC e Qconcursos: por assunto</span>' : '') +
      '<button type="button" id="caderno-editar" class="botao-mini botao-secundario" aria-pressed="' + (edicaoPlano === chaveCaderno(state) && !!edicaoPlano) + '">' + (edicaoPlano === chaveCaderno(state) && edicaoPlano ? 'Concluir edição' : 'Editar caderno') + '</button><button type="button" id="caderno-imprimir" class="botao-mini botao-quieto">Imprimir / PDF</button></div>' +
      '<div id="trilha-grupos">' + gs.map((g,i) => '<details class="card trilha-grupo" id="caderno-disc-' + i + '"' + ((disciplinasAbertas.get(chaveCaderno(state)) || new Set()).has(i) ? ' open' : '') + '><summary class="caderno-sec-head"><div><small>' + String(i+1).padStart(2,'0') + ' / ' + gs.length + (g.tipo ? ' · ' + esc(g.tipo) : '') + '</small><h2>' + esc(g.nome) + ' <span class="caderno-contagem">(' + g.topicos.length + ' subtópicos)</span></h2></div></summary><p class="sub">Escolha o subtópico e resolva quantas questões quiser.</p>' + g.topicos.map(t => {
        const ls = links(state,t);
        const pessoal = ls.some(l => l.pessoal);
        return '<article class="trilha-topico" data-busca="' + esc(normal(g.nome+t.nome)) + '"><div class="caderno-tema"><h3>' + esc(t.nome) + '</h3><small title="' + esc((t.vinculos && t.vinculos.links || []).map(l => l.aviso || '').filter(Boolean).join(' ')) + '">' + esc(pessoal ? 'Links adicionados por você' : t.referencia ? (t.referencia.code == null ? 'Sem código específico verificado' : (t.referencia.exact ? 'Categoria identificada no arquivo' : 'Categoria mais ampla') + ' · assunto ' + t.referencia.code) : (defaults(state,t).length ? (t.vinculos && t.vinculos.links.length && t.vinculos.links.every(l => l.code == null && !l.filtroAmplo) ? 'Catálogo do Gran: filtro específico ainda pendente' : rotuloFiltroGran(state,t)) : ls.length ? 'Links adicionados por você' : t.vinculos && t.vinculos.pendencia || 'Sem link de questões cadastrado para este subtópico')) + '</small></div><div class="caderno-acessos">' + renderAcessos(t,ls) + '<button class="botao-mini botao-quieto caderno-adicionar" data-trilha-adicionar="' + esc(t.chave) + '">' + (ls.length ? '+ Adicionar link' : 'Adicionar questões') + '</button></div></article>';
      }).join('') + '</details>').join('') + '</div><p id="trilha-vazia" hidden>Nenhum subtópico encontrado.</p><footer class="caderno-rodape">Seus links pertencem a este caderno. Acertos e erros das plataformas externas não são importados automaticamente.</footer></div></div></div>';
  }
  function ligar(state, api) {
    const raiz = document.getElementById('conteudo');
    const contato = raiz.querySelector('[data-caderno-contato]');
    if (contato) contato.onclick = () => api.contato && api.contato();
    const busca = raiz.querySelector('#trilha-busca');
    if (!busca) return;
    function filtrar() {
      let total = 0;
      raiz.querySelectorAll('.trilha-grupo').forEach(g => {
        let n = 0;
        g.querySelectorAll('.trilha-topico').forEach(t => { t.hidden = !t.dataset.busca.includes(normal(busca.value)); if (!t.hidden) n++; });
        g.hidden = !n; if (busca.value.trim() && n) g.open = true; total += n;
      });
      raiz.querySelector('#trilha-vazia').hidden = total > 0;
    };
    busca.oninput = filtrar;
    raiz.querySelectorAll('.trilha-grupo').forEach((g,i) => g.addEventListener('toggle', () => {
      const abertos = disciplinasAbertas.get(chaveCaderno(state)) || new Set();
      if (g.open) abertos.add(i); else abertos.delete(i);
      disciplinasAbertas.set(chaveCaderno(state), abertos);
    }));
    raiz.querySelector('#caderno-editar').onclick = function () {
      if (state.cadernoConsulta) { api.toast('Inicie este plano para salvar seus links pessoais.', 'erro'); return; }
      const aberto = raiz.querySelector('.caderno').classList.toggle('editando');
      edicaoPlano = aberto ? chaveCaderno(state) : null;
      const botao = raiz.querySelector('#caderno-editar'); botao.textContent = aberto ? 'Concluir edição' : 'Editar caderno'; botao.setAttribute('aria-pressed', String(aberto));
    };
    raiz.querySelector('#caderno-imprimir').onclick = () => window.print();
    raiz.querySelectorAll('[data-caderno-ir]').forEach(b => b.onclick = e => { e.preventDefault(); busca.value = ''; filtrar(); const alvo = raiz.querySelector('#caderno-disc-' + b.dataset.cadernoIr); raiz.querySelectorAll('.trilha-grupo').forEach(g => { g.open = g === alvo; }); alvo.hidden = false; alvo.open = true; alvo.scrollIntoView({ behavior: 'smooth', block: 'start' }); });

    raiz.querySelectorAll('[data-trilha-video-embed]').forEach(btn => {
      btn.onclick = function () {
        const embedUrl = urlSegura(btn.dataset.trilhaVideoEmbed || '');
        const origUrl = urlSegura(btn.dataset.trilhaVideoUrl || '');
        const titulo = btn.dataset.trilhaVideoTitulo || 'Vídeo de questões comentadas';
        const topico = btn.dataset.trilhaVideoTopico || '';
        const tempoMeta = btn.dataset.trilhaVideoTempo || '';
        if (!embedUrl) {
          if (origUrl) window.open(origUrl, '_blank', 'noopener,noreferrer');
          return;
        }
        const m = api.abrirModal(
          '<div class="caderno-video-modal">' +
            '<div class="caderno-video-modal-head">' +
              '<div class="caderno-video-modal-info">' +
                '<h3>' + esc(titulo) + '</h3>' +
                (topico || tempoMeta ? '<p class="sub">' + esc([topico, tempoMeta].filter(Boolean).join(' · ')) + '</p>' : '') +
              '</div>' +
              '<button type="button" class="modal-x" id="trilha-video-fechar" aria-label="Fechar vídeo" title="Fechar"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>' +
            '</div>' +
            '<div class="caderno-video-frame-wrap">' +
              '<iframe class="caderno-video-frame" src="' + esc(embedUrl) + '" title="' + esc(titulo) + '" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>' +
            '</div>' +
            '<div class="caderno-video-modal-foot">' +
              '<small>Se houver restrição de incorporação, abra o vídeo original.</small>' +
              '<div class="caderno-video-modal-acoes">' +
                (origUrl ? '<a class="botao-mini botao-secundario" href="' + esc(origUrl) + '" target="_blank" rel="noopener noreferrer">Abrir vídeo original ↗</a>' : '') +
                '<button type="button" class="botao-mini botao-quieto" id="trilha-video-sair">Fechar</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
        const f1 = m.querySelector('#trilha-video-fechar');
        const f2 = m.querySelector('#trilha-video-sair');
        if (f1) f1.onclick = api.fecharModal;
        if (f2) f2.onclick = api.fecharModal;
      };
    });

    raiz.querySelectorAll('[data-trilha-editar],[data-trilha-adicionar]').forEach(b => b.onclick = function () {
      if (state.cadernoConsulta) { api.toast('Inicie este plano para salvar seus links pessoais.', 'erro'); return; }
      const chave = b.dataset.trilhaEditar || b.dataset.trilhaAdicionar;
      const t = grupos(state).flatMap(g => g.topicos).find(x => x.chave === chave);
      const atual = b.dataset.link ? links(state, t).find(l => l.id === b.dataset.link) : null;
      const m = api.abrirModal('<h2>' + (atual ? 'Editar link' : 'Adicionar link') + '</h2><p>' + esc(t.nome) + '</p><form id="trilha-form"><label>Nome do material<input name="nome" required maxlength="160" value="' + esc(atual && atual.nome || '') + '"></label><label>Endereço do material<input name="url" type="url" required value="' + esc(atual && atual.url || '') + '" placeholder="https://…"></label><label><span><input name="principal" type="checkbox"> Link principal deste subtópico</span></label><p id="trilha-erro" role="alert"></p><div class="modal-acoes"><button type="button" id="trilha-cancelar" class="botao-quieto">Cancelar</button><button type="submit">Salvar link</button></div></form>');
      m.querySelector('#trilha-cancelar').onclick = api.fecharModal;
      m.querySelector('[name=principal]').checked = !!(atual && atual.principal);
      function manterOutrosLinks() {
        if (!atual || atual.pessoal) return;
        links(state,t).filter(l => !l.pessoal && !(atual.id === 'referencia' && l.id === 'referencia')).forEach(l => { if (!state.links.some(x => x.id === l.id)) state.links.push(Object.assign({},l,{tipo:'trilha',topicoChave:chave})); });
      }
      if (atual) {
        const remover = document.createElement('button'); remover.type = 'button'; remover.className = 'botao-quieto'; remover.textContent = 'Remover link';
        m.querySelector('.modal-acoes').prepend(remover);
        remover.onclick = function () {
          const antes = state.links.slice();
          manterOutrosLinks();
          const id = atual.id === 'referencia' ? 'trilha-removido-' + Date.now() : atual.id;
          const i = state.links.findIndex(l => l.id === id);
          const item = { id: id, tipo: 'trilha', topicoChave: chave, provedorOriginal: atual.provedorOriginal || provedor(atual), oculto: true, atualizadoEm: new Date().toISOString() };
          if (i < 0) state.links.push(item); else state.links[i] = item;
          if (api.salvar() === false) { state.links.splice(0, state.links.length, ...antes); m.querySelector('#trilha-erro').textContent = 'Não foi possível salvar a remoção.'; return; }
          api.fecharModal(); api.render(); api.toast('Link removido', 'sucesso');
        };
      }
      m.querySelector('form').onsubmit = function (e) {
        e.preventDefault();
        const f = e.currentTarget, url = urlSegura(f.elements.url.value.trim()), nome = f.elements.nome.value.trim();
        if (!url || !nome) { m.querySelector('#trilha-erro').textContent = 'Informe um nome e um endereço HTTP ou HTTPS válido, sem credenciais.'; return; }
        const antes = state.links.slice();
        manterOutrosLinks();
        // Mantém o link de referência quando o aluno adiciona uma alternativa.
        if (!atual && !state.links.some(l => l.tipo === 'trilha' && l.topicoChave === chave)) {
          defaults(state,t).forEach(ref => state.links.push(Object.assign({},ref,{id:'trilha-' + Date.now() + '-' + Math.random().toString(36).slice(2,8),tipo:'trilha',topicoChave:chave})));
        }
        const id = atual && atual.id !== 'referencia' ? atual.id : 'trilha-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
        const item = { id: id, tipo: 'trilha', ...(atual?.formato === 'video_comentado' ? { formato: atual.formato } : {}), topicoChave: chave, nome: nome, url: url, provedorOriginal: atual && (atual.provedorOriginal || provedor(atual)) || provedor({url:url}), principal: f.elements.principal.checked, atualizadoEm: new Date().toISOString() };
        if (item.principal) state.links.splice(0, state.links.length, ...state.links.map(l => l.tipo === 'trilha' && l.topicoChave === chave ? Object.assign({}, l, { principal: false }) : l));
        const ativo = state.planos.find(p => p.id === state.planoAtivoId); if (ativo) ativo.links = state.links;
        const i = state.links.findIndex(l => l.id === id);
        if (i < 0) state.links.push(item); else state.links[i] = item;
        try { const resultado = api.salvar(); if (resultado === false || (resultado && resultado.ok === false)) throw new Error('persistencia'); }
        catch (_) { state.links.splice(0, state.links.length, ...antes); m.querySelector('#trilha-erro').textContent = 'Não foi possível salvar. Tente novamente.'; return; }
        api.fecharModal(); api.render(); api.toast('Link salvo', 'sucesso');
      };
    });
  }
  function opcoesTopico(state, disciplinaId, disciplinaNome, topicoId, topicoNome, gsPre) {
    const gs = Array.isArray(gsPre) ? gsPre : (state && state.plano ? grupos(state) : []);
    const gsIdx = gs && gs._idx;
    const normDisc = normal(disciplinaNome);
    const normTop = normal(topicoNome);
    const chaveEsperada = (state && state.cadernoEstruturaId ? 'base:' + state.cadernoEstruturaId + ':' : 'plano:') + disciplinaId + ':' + topicoId;
    const chavePlano = 'plano:' + disciplinaId + ':' + topicoId;
    const grupo = gsIdx
      ? (gsIdx.porNormDisc.get(normDisc) || gsIdx.porChaveGrupo.get(chaveEsperada) || gsIdx.porChaveGrupo.get(chavePlano))
      : (gs.find(g => (g._norm || normal(g.nome)) === normDisc) || gs.find(g => g.topicos.some(t => t.chave === chaveEsperada || t.chave === chavePlano || (t.alternativas && t.alternativas.includes(chavePlano)))));
    let encontrados = [];
    if (grupo) {
      const gIdx = grupo._idx;
      const exato = gIdx
        ? (gIdx.porChaveTop.get(chaveEsperada) || gIdx.porChaveTop.get(chavePlano) || gIdx.porNormTop.get(normTop))
        : grupo.topicos.find(t => t.chave === chaveEsperada || t.chave === chavePlano || (t.alternativas && t.alternativas.includes(chavePlano)) || (t._norm || normal(t.nome)) === normTop);
      if (exato) encontrados = [exato];
      else {
        const tokens = normTop.length >= 6 ? [normTop] : [];
        encontrados = grupo.topicos.filter(t => {
          const nt = t._norm || normal(t.nome);
          return nt && normTop && (nt.includes(normTop) || normTop.includes(nt) || tokens.some(k => nt.includes(k)));
        });
      }
    }
    if (!encontrados.length) {
      const fallback = { chave: chavePlano, alternativas: [chavePlano, disciplinaId + ':' + topicoId], nome: topicoNome || topicoId, _norm: normTop, vinculos: null, qconcursos: null, tec: null };
      encontrados = [fallback];
    }
    const bancas = gsIdx
      ? gsIdx.rotuloBancas
      : ((state && state.plano && (ehTrf2(state) || ehTJSP(state) || ehTRT4(state) || ehTRT4Analista(state) || ehIFFAnalista(state) || ehIFFTecnico(state))) ? rotuloBancas(state) : '');
    const ehTrf2Flag = gsIdx ? gsIdx.ehTrf2 : undefined;
    return {
      rotuloBancas: bancas,
      subtopicos: encontrados.map(t => {
        const ls = state && state.plano ? links(state, t, ehTrf2Flag) : [];
        const temGran = ls.some(l => provedor(l) === 'gran');
        const temQc = ls.some(l => provedor(l) === 'qconcursos');
        const temTec = ls.some(l => provedor(l) === 'tec');
        return {
          chave: t.chave,
          nome: t.nome,
          links: ls,
          rotuloGran: state && state.plano && temDefaults(state, t) ? rotuloFiltroGran(state, t) : '',
          pendenteGran: !temGran && !!(t.vinculos && t.vinculos.links && t.vinculos.links.every(l => l.code == null && !l.filtroAmplo)),
          pendenteQconcursos: !temQc && !!(t.vinculos && !t.qconcursos),
          pendenteTec: !temTec && !!(window.CadernoTEC && t.vinculos && !t.tec),
          _topico: t
        };
      })
    };
  }
  function salvarLink(state, sub, dados) {
    if (!state || !sub || !sub._topico) throw new Error('Tópico inválido.');
    if (!Array.isArray(state.links)) state.links = [];
    const t = sub._topico, chave = t.chave, atual = dados.atual || null;
    const url = urlSegura(String(dados.url || '').trim()), nome = String(dados.nome || '').trim();
    const video = dados.formato === 'video_comentado';
    if (video && !url.startsWith('https://')) throw new Error('Informe o endereço HTTPS do vídeo.');
    if (!url || !nome) throw new Error('Informe um nome e um endereço HTTP ou HTTPS válido, sem credenciais.');
    if (atual && !atual.pessoal) {
      links(state, t).filter(l => !l.pessoal && !(atual.id === 'referencia' && l.id === 'referencia')).forEach(l => {
        if (!state.links.some(x => x.id === l.id)) state.links.push(Object.assign({}, l, { tipo: 'trilha', topicoChave: chave }));
      });
    }
    if (!atual && !state.links.some(l => l.tipo === 'trilha' && l.topicoChave === chave)) {
      defaults(state, t).forEach(ref => state.links.push(Object.assign({}, ref, { id: 'trilha-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), tipo: 'trilha', topicoChave: chave })));
    }
    const id = atual && atual.id !== 'referencia' ? atual.id : 'trilha-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    const preservarEmbeddable = atual && atual.url === url && atual.embeddable === false;
    const item = { id: id, tipo: 'trilha', ...(video ? { formato: 'video_comentado' } : {}), ...(preservarEmbeddable ? { embeddable: false } : {}), topicoChave: chave, nome: nome, url: url, provedorOriginal: (atual && (atual.provedorOriginal || provedor(atual))) || provedor({ url: url }), principal: !!dados.principal, atualizadoEm: new Date().toISOString() };
    if (item.principal) state.links.splice(0, state.links.length, ...state.links.map(l => l.tipo === 'trilha' && l.topicoChave === chave ? Object.assign({}, l, { principal: false }) : l));
    const i = state.links.findIndex(l => l.id === id);
    if (i < 0) state.links.push(item); else state.links[i] = item;
    const ativo = Array.isArray(state.planos) ? state.planos.find(p => p.id === state.planoAtivoId) : null;
    if (ativo) ativo.links = state.links;
    return item;
  }
  function removerLink(state, sub, atual) {
    if (!state || !sub || !sub._topico || !atual) return;
    if (!Array.isArray(state.links)) state.links = [];
    const t = sub._topico, chave = t.chave;
    if (!atual.pessoal) {
      links(state, t).filter(l => !l.pessoal && !(atual.id === 'referencia' && l.id === 'referencia')).forEach(l => {
        if (!state.links.some(x => x.id === l.id)) state.links.push(Object.assign({}, l, { tipo: 'trilha', topicoChave: chave }));
      });
    }
    const id = atual.id === 'referencia' ? 'trilha-removido-' + Date.now() : atual.id;
    const i = state.links.findIndex(l => l.id === id);
    const item = { id: id, tipo: 'trilha', topicoChave: chave, provedorOriginal: atual.provedorOriginal || provedor(atual), oculto: true, atualizadoEm: new Date().toISOString() };
    if (i < 0) state.links.push(item); else state.links[i] = item;
    const ativo = Array.isArray(state.planos) ? state.planos.find(p => p.id === state.planoAtivoId) : null;
    if (ativo) ativo.links = state.links;
  }
  window.Trilha = { render: render, ligar: ligar, grupos: grupos, urlSegura: urlSegura, infoVideo: infoVideo, formatarTempoYoutube: formatarTempoYoutube, opcoesTopico: opcoesTopico, provedor: provedor, dicaLink: dicaLink, rotuloLink: rotuloLink, salvarLink: salvarLink, removerLink: removerLink };
})();

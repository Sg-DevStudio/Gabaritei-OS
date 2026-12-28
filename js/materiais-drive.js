(function (global) {
  'use strict';

  const DRIVE_API = 'https://www.googleapis.com/drive/v3';
  const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const DB_NAME = 'gabaritei-materiais-v1';
  const DB_STORE = 'arquivos';
  const PASTA_RAIZ = 'Gabaritei OS';
  const PASTA_MATERIAIS = 'Materiais';
  const FILE_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;

  let dbPromise = null;
  let driveTokenCache = '';
  let driveUsuario = '';
  const DRIVE_SESSAO = 'gabaritei.drive.sessao';
  let drivePastaIdCache = '';

  function agoraISO() {
    return new Date().toISOString();
  }

  function novoId(prefixo) {
    return (prefixo || 'mat') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function hexParaRgb(hex) {
    const clean = String(hex || '#FACC15').replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean.padEnd(6, '0');
    return {
      r: parseInt(full.slice(0, 2), 16) / 255,
      g: parseInt(full.slice(2, 4), 16) / 255,
      b: parseInt(full.slice(4, 6), 16) / 255,
    };
  }

  // ---------- IndexedDB (cache local offline de PDFs) ----------
  function abrirDb() {
    if (typeof indexedDB === 'undefined')
      return Promise.reject(new Error('Armazenamento local de PDFs indispon\u00edvel neste navegador.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error('Falha ao abrir cache local de PDFs.'));
      };
    });
    return dbPromise;
  }

  async function idbPut(chave, valor) {
    const db = await abrirDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(valor, chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Falha ao salvar PDF localmente.'));
    });
  }

  async function idbGet(chave) {
    const db = await abrirDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(chave);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('Falha ao ler PDF local.'));
    });
  }

  async function idbDel(chave) {
    const db = await abrirDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Falha ao remover PDF local.'));
    });
  }

  async function paraUint8(dados) {
    if (dados instanceof Uint8Array) return dados;
    if (dados instanceof ArrayBuffer) return new Uint8Array(dados);
    if (dados && typeof dados.arrayBuffer === 'function') return new Uint8Array(await dados.arrayBuffer());
    throw new Error('Conte\u00fado de PDF inv\u00e1lido.');
  }

  async function salvarPdfLocal(id, dados, opcoes) {
    const bytes = await paraUint8(dados);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    if (opcoes?.comoBase) await idbPut('base:' + id, buffer);
    else await idbPut('atual:' + id, buffer);
    return bytes;
  }

  async function lerPdfLocal(id, opcoes) {
    const pref = opcoes && opcoes.base ? 'base:' : 'atual:';
    let buf = await idbGet(pref + id);
    if (!buf && !opcoes?.base) buf = await idbGet('base:' + id);

    return buf ? new Uint8Array(buf) : null;
  }

  async function removerPdfLocal(id) {
    await idbDel('atual:' + id);
    await idbDel('base:' + id);
  }

  // ---------- Modelo de metadados e v\u00ednculos entre planos ----------
  function criarMaterial(dados) {
    const agora = agoraISO();
    const total = Math.max(0, Math.round(Number(dados.totalPaginas) || 0));
    const vinculos = [];
    if (dados.planoId && dados.topicoId) {
      vinculos.push({
        planoId: String(dados.planoId),
        disciplinaId: String(dados.disciplinaId || ''),
        topicoId: String(dados.topicoId),
      });
    }
    return {
      id: dados.id || novoId('mat'),
      nome: String(dados.nome || 'Material.pdf')
        .trim()
        .slice(0, 160),
      totalPaginas: total,
      paginaAtual: total > 0 ? 1 : 0,
      paginasLidas: [],
      tamanhoBytes: Math.max(0, Math.round(Number(dados.tamanhoBytes) || 0)),
      driveFileId: dados.driveFileId || '',
      driveModifiedTime: dados.driveModifiedTime || '',
      vinculos: vinculos,
      marcacoes: Array.isArray(dados.marcacoes) ? dados.marcacoes : [],
      criadoEm: dados.criadoEm || agora,
      atualizadoEm: agora,
    };
  }

  function urlMaterialSegura(valor) {
    if (typeof valor !== 'string' || !/^https:\/\//i.test(valor.trim())) return '';
    try {
      const url = new URL(valor.trim());
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch (_) {
      return '';
    }
  }

  const COBERTURAS_VIDEO = new Set(['parcial', 'modulo']);

  function limparRecorte(valor) {
    return typeof valor === 'string' ? valor.trim().slice(0, 220) : '';
  }

  function limparSubtopicos(lista) {
    if (!Array.isArray(lista)) return [];
    const out = [];
    for (const item of lista) {
      if (!item || typeof item !== 'object') continue;
      const titulo = String(item.titulo || '').trim().slice(0, 80);
      const pagina = Math.round(Number(item.pagina) || 0);
      if (titulo && pagina >= 1 && pagina <= 99999) out.push({ titulo, pagina });
      if (out.length >= 12) break;
    }
    return out;
  }

  function limparAulasExtras(lista) {
    if (!Array.isArray(lista)) return [];
    const out = [];
    for (const item of lista) {
      if (!item || typeof item !== 'object') continue;
      const titulo = String(item.titulo || '').trim().slice(0, 140);
      const url = urlMaterialSegura(item.url);
      if (titulo && url) out.push({ titulo, url });
      if (out.length >= 12) break;
    }
    return out;
  }

  function extrairSubtopicosPaginas(texto) {
    if (typeof texto !== 'string' || !texto.trim()) return [];
    const out = [];
    const partes = texto.split(/\s*;\s*/);
    for (const parte of partes) {
      const m = parte.trim().match(/^(.+?)\s*\(p\.?\s*(\d{1,5})\)\s*$/i);
      if (m) {
        const titulo = m[1].trim().slice(0, 80);
        const pagina = parseInt(m[2], 10);
        if (titulo && pagina >= 1) out.push({ titulo, pagina });
      }
      if (out.length >= 12) break;
    }
    return out;
  }

  function paginaInicialDoVinculo(material, vinculo) {
    const leitura = vinculo?.leitura || material;
    const pagLida = Math.round(Number(leitura?.paginaAtual) || 0);
    const lidas = Array.isArray(leitura?.paginasLidas) ? leitura.paginasLidas.length : 0;
    if (pagLida > 1 || (pagLida >= 1 && lidas > 0)) return pagLida;
    const subs = limparSubtopicos(vinculo?.subtopicos);
    if (subs.length) return subs[0].pagina;
    const rec = String(vinculo?.recorte || '');
    const m = rec.match(/\bp\.?\s*(\d{1,5})\b/i);
    if (m) return Math.max(1, parseInt(m[1], 10));
    return 1;
  }

  function normalizarNomePdf(nome) {
    return String(nome || '')
      .replace(/\.pdf$/i, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function vincularMaterial(material, vinculo) {
    if (!material || !vinculo || !vinculo.planoId || !vinculo.topicoId) return material;
    if (!Array.isArray(material.vinculos)) material.vinculos = [];
    const existente = material.vinculos.find(
      (v) => v && v.planoId === String(vinculo.planoId) && v.topicoId === String(vinculo.topicoId),
    );
    const videoaula = vinculo.tipo === 'videoaula' && !!urlMaterialSegura(material.url);
    const cobertura = videoaula && COBERTURAS_VIDEO.has(vinculo.cobertura) ? vinculo.cobertura : '';
    const recorte = limparRecorte(vinculo.recorte);
    const editalRef = typeof vinculo.editalRef === 'string' ? vinculo.editalRef.trim().slice(0, 120) : '';
    const subtopicos = !videoaula ? limparSubtopicos(vinculo.subtopicos) : [];
    const aulasExtras = videoaula ? limparAulasExtras(vinculo.aulasExtras) : [];
    if (!existente) {
      material.vinculos.push({
        planoId: String(vinculo.planoId),
        disciplinaId: String(vinculo.disciplinaId || ''),
        topicoId: String(vinculo.topicoId),
        ...(videoaula ? { tipo: 'videoaula' } : {}),
        ...(cobertura ? { cobertura } : {}),
        ...(recorte ? { recorte } : {}),
        ...(editalRef ? { editalRef } : {}),
        ...(subtopicos.length ? { subtopicos } : {}),
        ...(aulasExtras.length ? { aulasExtras } : {}),
      });
      material.atualizadoEm = agoraISO();
    } else {
      let alterou = false;
      if (videoaula && existente.tipo !== 'videoaula') {
        existente.tipo = 'videoaula';
        alterou = true;
      }
      if (videoaula && vinculo.cobertura !== undefined) {
        if (cobertura && existente.cobertura !== cobertura) {
          existente.cobertura = cobertura;
          alterou = true;
        } else if (!cobertura && existente.cobertura) {
          delete existente.cobertura;
          alterou = true;
        }
      }
      if (recorte && existente.recorte !== recorte) {
        existente.recorte = recorte;
        alterou = true;
      }
      if (editalRef && existente.editalRef !== editalRef) {
        existente.editalRef = editalRef;
        alterou = true;
      }
      if (subtopicos.length) {
        existente.subtopicos = subtopicos;
        alterou = true;
      }
      if (aulasExtras.length) {
        existente.aulasExtras = aulasExtras;
        alterou = true;
      }
      if (alterou) material.atualizadoEm = agoraISO();
    }
    return material;
  }

  function vincularDoDrive(lista, arquivoDrive, vinculo) {
    if (!Array.isArray(lista)) throw new Error('Lista de materiais inválida.');
    const fileId = String(arquivoDrive?.id || '').trim();
    if (!FILE_ID_RE.test(fileId)) throw new Error('Identificador de arquivo do Drive inválido.');
    const nomeLimpo = String(arquivoDrive?.name || arquivoDrive?.nome || 'Material.pdf').trim().slice(0, 160);
    const nomeChave = normalizarNomePdf(nomeLimpo);
    const existente = lista.find(
      (m) =>
        m &&
        !m.excluidoEm &&
        !m.url &&
        (m.driveFileId === fileId ||
          m.driveOriginalId === fileId ||
          (!m.driveFileId && nomeChave && normalizarNomePdf(m.nome) === nomeChave)),
    );
    const tamanho = Math.max(0, Math.round(Number(arquivoDrive?.size ?? arquivoDrive?.tamanhoBytes) || 0));
    const paginas = Math.max(0, Math.round(Number(arquivoDrive?.totalPaginas) || 0));
    const modificado = String(arquivoDrive?.modifiedTime || arquivoDrive?.driveModifiedTime || '');
    if (existente) {
      if (!existente.driveFileId) existente.driveFileId = fileId;
      if (!existente.driveOriginalId) existente.driveOriginalId = fileId;
      if (modificado && !existente.driveModifiedTime) existente.driveModifiedTime = modificado;
      if (tamanho && !existente.tamanhoBytes) existente.tamanhoBytes = tamanho;
      if (paginas && !existente.totalPaginas) existente.totalPaginas = paginas;
      vincularMaterial(existente, vinculo);
      return { material: existente, reutilizado: true };
    }
    const material = criarMaterial({
      nome: nomeLimpo.replace(/\.pdf$/i, '') || nomeLimpo,
      totalPaginas: paginas,
      tamanhoBytes: tamanho,
      driveFileId: fileId,
      driveModifiedTime: modificado,
    });
    material.driveOriginalId = fileId;
    vincularMaterial(material, vinculo);
    lista.unshift(material);
    return { material, reutilizado: false };
  }

  function desvincularMaterial(material, vinculo) {
    if (!material || !Array.isArray(material.vinculos)) return material;
    material.vinculos = material.vinculos.filter(
      (v) => !(v && v.planoId === String(vinculo.planoId) && v.topicoId === String(vinculo.topicoId)),
    );
    material.atualizadoEm = agoraISO();
    return material;
  }

  function contarPlanosVinculados(material) {
    const ids = new Set(((material && material.vinculos) || []).map((v) => v && v.planoId).filter(Boolean));
    return ids.size;
  }

  function materiaisDoTopico(lista, planoId, disciplinaId, topicoId) {
    return (lista || []).filter(
      (m) =>
        m &&
        !m.excluidoEm &&
        Array.isArray(m.vinculos) &&
        m.vinculos.some((v) => v && v.planoId === String(planoId) && v.topicoId === String(topicoId)),
    );
  }

  function registrarLeitura(material, paginaAtual, totalPaginas) {
    if (!material) return material;
    const total = Math.max(material.totalPaginas || 0, Math.round(Number(totalPaginas) || 0));
    if (total > 0) material.totalPaginas = total;
    const pag = Math.max(1, Math.min(material.totalPaginas || 99999, Math.round(Number(paginaAtual) || 1)));
    material.paginaAtual = pag;
    const conjunto = new Set(
      Array.isArray(material.paginasLidas)
        ? material.paginasLidas.filter((n) => Number.isInteger(n) && n >= 1)
        : [],
    );
    conjunto.add(pag);
    material.paginasLidas = Array.from(conjunto).sort((a, b) => a - b);
    material.atualizadoEm = agoraISO();
    return material;
  }

  function progressoLeitura(material) {
    const total = Math.max(0, Math.round(Number(material && material.totalPaginas) || 0));
    const atual = Math.max(0, Math.round(Number(material && material.paginaAtual) || 0));
    const lidas = new Set((material?.paginasLidas || []).filter((n) => Number.isInteger(n) && n > 0 && n <= total))
      .size;
    const pct = total ? (lidas === total ? 100 : Math.floor((lidas * 100) / total)) : 0;
    return { paginaAtual: atual || (total > 0 ? 1 : 0), totalPaginas: total, lidas, pct };
  }

  // ---------- Cliente oficial Google Drive API v3 (drive.file) ----------
  function criarClienteDrive(token, request) {
    const fetchFn = request || global.fetch.bind(global);
    if (!token) throw new Error('Conecte sua conta Google para usar o Google Drive.');

    async function chamarJson(url, opcoes) {
      const opts = Object.assign({ method: 'GET' }, opcoes);
      const headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
      const resp = await fetchFn(url, {
        method: opts.method,
        headers,
        body: opts.body,
        redirect: 'error',
        cache: 'no-store',
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.ok) return json;
      const erro = new Error('O Google Drive n\u00e3o concluiu a opera\u00e7\u00e3o. Tente novamente.');
      erro.status = resp.status;
      const motivos = ((json.error && json.error.errors) || [])
        .map((e) => e.reason)
        .concat(((json.error && json.error.details) || []).map((d) => d.reason));
      if (resp.status === 401 && driveTokenCache === token) definirSessaoDrive('', '');
      if (resp.status === 401)
        erro.message = 'Sua sess\u00e3o do Google Drive expirou. Clique em Conectar Google Drive novamente.';
      else if (motivos.includes('accessNotConfigured') || motivos.includes('SERVICE_DISABLED')) {
        erro.message =
          'A Google Drive API precisa ser ativada no projeto Google Cloud do Gabaritei. Seus PDFs continuam salvos localmente.';
      } else if (resp.status === 404) erro.message = 'Arquivo n\u00e3o encontrado no Google Drive.';
      else if (resp.status === 429)
        erro.message = 'Limite tempor\u00e1rio do Google Drive atingido. Tente novamente em instantes.';
      throw erro;
    }

    async function buscarOuCriarPasta(nome, parentId) {
      const qParts = [
        "mimeType = 'application/vnd.google-apps.folder'",
        "name = '" + nome.replace(/'/g, "\\'") + "'",
        'trashed = false',
      ];
      if (parentId) qParts.push("'" + parentId + "' in parents");
      const params = new URLSearchParams({ q: qParts.join(' and '), fields: 'files(id,name)', pageSize: '5' });
      const busca = await chamarJson(DRIVE_API + '/files?' + params);
      if (busca.files && busca.files.length > 0) return busca.files[0].id;
      const meta = { name: nome, mimeType: 'application/vnd.google-apps.folder' };
      if (parentId) meta.parents = [parentId];
      const criada = await chamarJson(DRIVE_API + '/files?fields=id,name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(meta),
      });
      return criada.id;
    }

    async function garantirPasta() {
      const raizId = await buscarOuCriarPasta(PASTA_RAIZ, '');
      return buscarOuCriarPasta(PASTA_MATERIAIS, raizId);
    }

    async function garantirPastaDisciplina(pastaId, nome) {
      return nome ? buscarOuCriarPasta(String(nome).trim().slice(0, 120), pastaId) : pastaId;
    }

    async function enviarNovoPdf(dados, nome, folderId, mime = 'application/pdf') {
      const bytes = await paraUint8(dados);
      const boundary = 'gabaritei_' + Date.now().toString(36);
      const meta = { name: nome, mimeType: mime };
      if (folderId) meta.parents = [folderId];
      const parteMeta =
        '--' +
        boundary +
        '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(meta) +
        '\r\n--' +
        boundary +
        '\r\nContent-Type: ' +
        mime +
        '\r\n\r\n';
      const fim = '\r\n--' + boundary + '--';
      const enc = new TextEncoder();
      const head = enc.encode(parteMeta);
      const tail = enc.encode(fim);
      const corpo = new Uint8Array(head.length + bytes.length + tail.length);
      corpo.set(head, 0);
      corpo.set(bytes, head.length);
      corpo.set(tail, head.length + bytes.length);
      return chamarJson(DRIVE_UPLOAD + '/files?uploadType=multipart&fields=id,name,size,modifiedTime', {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
        body: corpo,
      });
    }

    async function atualizarPdf(fileId, dados, opcoes) {
      if (!FILE_ID_RE.test(String(fileId || '')))
        throw new Error('Identificador de arquivo do Drive inv\u00e1lido.');
      const opts = opcoes || {};
      if (opts.modifiedTimeEsperado && !opts.forcar) {
        const atual = await chamarJson(
          DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?fields=id,modifiedTime',
        );
        if (atual.modifiedTime && atual.modifiedTime !== opts.modifiedTimeEsperado) {
          const conflito = new Error(
            'Este PDF foi alterado em outro aparelho. Deseja sobrescrever com suas marca\u00e7\u00f5es atuais?',
          );
          conflito.codigo = 'CONFLITO_VERSAO';
          conflito.remoteModifiedTime = atual.modifiedTime;
          throw conflito;
        }
      }
      const bytes = await paraUint8(dados);
      return chamarJson(
        DRIVE_UPLOAD +
          '/files/' +
          encodeURIComponent(fileId) +
          '?uploadType=media&fields=id,name,size,modifiedTime',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/pdf' },
          body: bytes,
        },
      );
    }

    function metadadosPdf(fileId) {
      return chamarJson(DRIVE_API + '/files/' + encodeURIComponent(fileId) +
        '?fields=id,modifiedTime,headRevisionId,appProperties,sha256Checksum');
    }

    async function baixarBasePdf(mat) {
      const id = mat.driveOriginalId || mat.driveFileId;
      const remoto = await metadadosPdf(id);
      const bytes = await baixarPdf(id, remoto.appProperties?.gabariteiBase || '');
      if (mat && !mat.driveModifiedTime && remoto.modifiedTime && (!mat.driveFileId || id === mat.driveFileId)) {
        mat.driveModifiedTime = remoto.modifiedTime;
      }
      return bytes;
    }

    async function salvarEdicaoPdf(mat, bytes, base, versao) {
      const id = mat.driveFileId;
      const caminho = '/files/' + encodeURIComponent(id);
      const remoto = await metadadosPdf(id);
      const checksum = await assinaturaPdf(bytes);
      if (remoto.sha256Checksum === checksum) return remoto;
      const baseChecksum = base ? await assinaturaPdf(base) : '';
      const baselineConfirmadaPorHash =
        !versao && !!baseChecksum && !!remoto.sha256Checksum && remoto.sha256Checksum === baseChecksum;
      if (!baselineConfirmadaPorHash && (!versao || remoto.modifiedTime !== versao))
        throw new Error('O PDF mudou no Drive. Suas marcações estão guardadas neste navegador.');
      let revisaoBase = remoto.appProperties?.gabariteiBase;
      if (!revisaoBase && (!mat.driveOriginalId || mat.driveOriginalId === id)) {
        revisaoBase = remoto.headRevisionId;
        if (!revisaoBase || remoto.sha256Checksum !== baseChecksum)
          throw new Error('O original no Drive não corresponde ao deste navegador. O rascunho foi preservado.');
        await chamarJson(DRIVE_API + caminho + '/revisions/' + encodeURIComponent(revisaoBase), {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keepForever: true }),
        });
      }
      const atual = await metadadosPdf(id);
      if (atual.headRevisionId !== remoto.headRevisionId)
        throw new Error('Outra revisão apareceu no Drive. O rascunho foi preservado.');
      const boundary = 'gabaritei-' + novoId('pdf');
      const propriedades = revisaoBase ? { appProperties: { gabariteiBase: revisaoBase } } : {};
      const corpo = new Blob([
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(propriedades) + '\r\n--' + boundary + '\r\nContent-Type: application/pdf\r\n\r\n',
        bytes, '\r\n--' + boundary + '--\r\n',
      ]);
      const salvo = await chamarJson(DRIVE_UPLOAD + caminho + '?uploadType=multipart&fields=id,modifiedTime,headRevisionId,sha256Checksum', {
        method: 'PATCH', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: corpo,
      });
      if (salvo.id !== id || salvo.sha256Checksum !== checksum || !salvo.modifiedTime)
        throw new Error('O Drive ainda não confirmou o conteúdo do PDF. O rascunho foi preservado.');
      return salvo;
    }

    async function baixarPdf(fileId, revisao) {
      if (!FILE_ID_RE.test(String(fileId || '')))
        throw new Error('Identificador de arquivo do Drive inv\u00e1lido.');
      const resp = await fetchFn(DRIVE_API + '/files/' + encodeURIComponent(fileId) +
        (revisao ? '/revisions/' + encodeURIComponent(revisao) : '') + '?alt=media', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'error',
        cache: 'no-store',
      });
      if (!resp.ok) {
        if (resp.status === 401 && driveTokenCache === token) definirSessaoDrive('', '');
        const erro = new Error(
          resp.status === 401
            ? 'Sua sess\u00e3o do Google Drive expirou. Conecte novamente.'
            : resp.status === 403 || resp.status === 404
              ? 'Este PDF n\u00e3o est\u00e1 acess\u00edvel pela permiss\u00e3o atual do Google Drive. Envie-o pelo Gabaritei para liberar a leitura integrada.'
              : 'N\u00e3o foi poss\u00edvel baixar o PDF do Google Drive.',
        );
        erro.status = resp.status;
        throw erro;
      }
      return new Uint8Array(await resp.arrayBuffer());
    }

    async function listarPdfsPasta(folderId) {
      const q = "'" + folderId + "' in parents and mimeType = 'application/pdf' and trashed = false";
      const params = new URLSearchParams({
        q,
        fields: 'files(id,name,size,modifiedTime)',
        orderBy: 'modifiedTime desc',
        pageSize: '100',
      });
      const res = await chamarJson(DRIVE_API + '/files?' + params);
      return res.files || [];
    }

    async function listarPdfsArvore(folderId) {
      const vistos = new Map();
      const adicionar = (itens, pasta) => {
        for (const f of itens || []) {
          if (f && f.id && !vistos.has(f.id)) vistos.set(f.id, { ...f, pasta });
        }
      };
      adicionar(await listarPdfsPasta(folderId), '');
      const qSub =
        "'" + folderId + "' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false";
      const paramsSub = new URLSearchParams({
        q: qSub,
        fields: 'files(id,name)',
        orderBy: 'name',
        pageSize: '50',
      });
      const subs = (await chamarJson(DRIVE_API + '/files?' + paramsSub)).files || [];
      for (const sub of subs) {
        if (!sub || !sub.id) continue;
        adicionar(await listarPdfsPasta(sub.id), sub.name || '');
      }
      return Array.from(vistos.values()).sort((a, b) =>
        String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')),
      );
    }

    return {
      garantirPasta,
      garantirPastaDisciplina,
      enviarNovoPdf,
      atualizarPdf,
      baixarPdf,
      baixarBasePdf,
      salvarEdicaoPdf,
      listarPdfsPasta,
      listarPdfsArvore,
    };
  }

  async function assinaturaPdf(bytes) {
    const digest = await global.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
  }

  function termos(texto) {
    return new Set(
      String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length > 2 && !['dos', 'das', 'com', 'para', 'pdf'].includes(t)),
    );
  }

  function relevancia(mat, assunto, planos) {
    const busca = termos(assunto);
    if (!busca.size) return 0;
    const titulos = [mat.nome];
    for (const v of mat.vinculos || []) {
      const plano = planos.find((p) => p.id === v.planoId);
      const disciplina = plano?.disciplinas?.find((d) => d.id === v.disciplinaId);
      titulos.push(disciplina?.topicos?.find((t) => t.id === v.topicoId)?.nome);
    }
    return Math.max(
      ...titulos.map((titulo) => {
        const nomes = termos(titulo);
        const comuns = [...busca].filter((t) => nomes.has(t)).length;
        return comuns / (busca.size + nomes.size - comuns);
      }),
    );
  }

  const emEnvio = new Set();
  async function enviarVersao(mat, bytes, base, cliente, pasta, persistir) {
    if (emEnvio.has(mat.id)) throw new Error('Envio em andamento. Aguarde antes de salvar novamente.');
    emEnvio.add(mat.id);
    try {
      const nome = mat.nome.replace(/\.pdf$/i, '') + '.pdf';
      if (!mat.driveFileId) {
        const novo = await cliente.enviarNovoPdf(base, nome, pasta);
        mat.driveOriginalId = mat.driveFileId = novo.id;
        mat.driveModifiedTime = novo.modifiedTime;
        await persistir();
      }
      const resultado = await cliente.salvarEdicaoPdf(mat, bytes, base, mat.driveModifiedTime);
      mat.driveFileId = resultado.id;
      mat.driveModifiedTime = resultado.modifiedTime;
      mat.atualizadoEm = agoraISO();
      await persistir();
    } finally {
      emEnvio.delete(mat.id);
    }
  }

  async function marcarPendente(mat, tipo, rascunho) {
    const item = { tipo, arquivo: mat.driveFileId, versao: mat.driveModifiedTime, id: novoId('fila') };
    if (!rascunho) return idbPut('fila:' + mat.id, item);
    const db = await abrirDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const store = tx.objectStore(DB_STORE);
      const chave = 'fila:' + mat.id;
      const req = store.get(chave);
      req.onsuccess = () => {
        const atual = req.result;
        const removidas = new Set([...(atual?.rascunho?.removidas || []), ...rascunho.removidas]);
        const notas = new Map();
        for (const nota of [...(atual?.rascunho?.marcacoes || []), ...rascunho.marcacoes]) {
          if (!removidas.has(nota.id)) notas.set(nota.id, nota);
        }
        item.rascunho = { marcacoes: [...notas.values()], removidas: [...removidas] };
        if (atual?.rascunho) {
          item.arquivo = atual.arquivo;
          item.versao = atual.versao;
        }
        store.put(item, chave);
      };
      tx.oncomplete = () => resolve(item.rascunho);
      tx.onabort = () => reject(tx.error || new Error('Falha ao guardar o rascunho local.'));
    });
  }
  async function alterarFila(mat, transformar) {
    const db = await abrirDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const store = tx.objectStore(DB_STORE);
      const chave = 'fila:' + mat.id;
      const req = store.get(chave);
      let mudou = false;
      req.onsuccess = () => {
        if (!req.result) return;
        const novo = transformar(req.result);
        if (novo === req.result) return;
        mudou = true;
        if (novo) store.put(novo, chave);
        else store.delete(chave);
      };
      tx.oncomplete = () => resolve(mudou);
      tx.onabort = () => reject(tx.error || new Error('Falha na fila local do PDF.'));
    });
  }
  async function pendencia(mat) {
    return idbGet('fila:' + mat.id);
  }
  async function sincronizarMaterial(mat, persistir, disciplinaNome) {
    if (global.navigator?.locks)
      return global.navigator.locks.request('gabaritei-pdf:' + mat.id, () => sincronizarFila(mat, persistir, disciplinaNome));
    return sincronizarFila(mat, persistir, disciplinaNome);
  }
  async function sincronizarFila(mat, persistir, disciplinaNome) {
    const item = await pendencia(mat);
    if (!item || !driveConectado()) return false;
    if (item.arquivo !== mat.driveFileId || item.versao !== mat.driveModifiedTime)
      throw new Error('Outra versão foi detectada. A cópia local foi preservada.');
    const { token, pastaId } = obterSessaoDrive();
    const cliente = criarClienteDrive(token);
    const base = await lerPdfLocal(mat.id, { base: true });
    const bytes = item.rascunho && base
      ? (item.bytes || await aplicarMarcacoesNoPdf(base, item.rascunho.marcacoes, await global.GabariteiPdfReader.carregarPdfLib()))
      : await lerPdfLocal(mat.id);
    if (item.rascunho && bytes && !item.bytes) {
      item.bytes = bytes;
      if (!(await alterarFila(mat, atual => atual.id === item.id ? item : atual))) return false;
    }
    if (!bytes || !base) throw new Error('PDF incompleto neste aparelho.');
    const raiz = pastaId || (await cliente.garantirPasta());
    const pasta = !mat.driveFileId && disciplinaNome
      ? await cliente.garantirPastaDisciplina(raiz, disciplinaNome) : raiz;
    if (token !== driveTokenCache) return false;
    if (item.tipo === 'original') {
      if (emEnvio.has(mat.id)) return false;
      emEnvio.add(mat.id);
      try {
        const res = await cliente.enviarNovoPdf(base, mat.nome.replace(/\.pdf$/i, '') + '.pdf', pasta);
        mat.driveOriginalId = mat.driveFileId = res.id;
        mat.driveModifiedTime = res.modifiedTime;
        persistir();
      } finally {
        emEnvio.delete(mat.id);
      }
    } else {
      await enviarVersao(mat, bytes, base, cliente, pasta, async () => {
        await alterarFila(mat, atual => atual.arquivo === item.arquivo && atual.versao === item.versao
          ? { ...atual, arquivo: mat.driveFileId, versao: mat.driveModifiedTime } : atual);
        await persistir();
      });
    }
    if ((await pendencia(mat))?.id === item.id) {
      if (item.rascunho) {
        await salvarPdfLocal(mat.id, bytes);
        await idbPut('confirmacao:' + mat.id, { arquivo: mat.driveFileId, versao: mat.driveModifiedTime });
      }
      await alterarFila(mat, atual => atual.id === item.id ? null : atual);
    }
    return true;
  }

  async function resumoLocal(mat) {
    const base = await idbGet('base:' + mat.id);
    const atual = await idbGet('atual:' + mat.id);
    return {
      disponivel: !!base,
      tamanho: (base?.byteLength || 0) + (atual?.byteLength || 0),
      pendente: !!(await pendencia(mat)),
    };
  }

  function driveConectado() {
    return !!driveTokenCache;
  }
  function notificarSessaoDrive() {
    try {
      if (typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('gabaritei-drive-change', {
          detail: { uid: driveUsuario, conectado: !!driveTokenCache, pastaId: drivePastaIdCache },
        }));
      }
    } catch (_) {}
  }
  function definirSessaoDrive(token, pastaId) {
    driveTokenCache = token || '';
    if (pastaId !== undefined) drivePastaIdCache = pastaId || '';
    try {
      if (driveTokenCache && driveUsuario) sessionStorage.setItem(DRIVE_SESSAO, JSON.stringify({ uid: driveUsuario, token: driveTokenCache, pasta: drivePastaIdCache, ate: Date.now() + 45 * 60000 }));
      else sessionStorage.removeItem(DRIVE_SESSAO);
    } catch (_) { /* A conexão continua ativa nesta página. */ }
    notificarSessaoDrive();
  }
  function identificarUsuarioDrive(uid) {
    const proximo = uid || '';
    if (proximo && proximo === driveUsuario && driveTokenCache) return;
    driveUsuario = proximo;
    driveTokenCache = ''; drivePastaIdCache = '';
    try {
      const sessao = JSON.parse(sessionStorage.getItem(DRIVE_SESSAO) || 'null');
      if (sessao && sessao.uid === driveUsuario && sessao.ate > Date.now()) {
        driveTokenCache = sessao.token || ''; drivePastaIdCache = sessao.pasta || '';
      } else sessionStorage.removeItem(DRIVE_SESSAO);
    } catch (_) { /* Sem persistência, será necessário reconectar. */ }
    notificarSessaoDrive();
  }
  function obterSessaoDrive() {
    return { token: driveTokenCache, pastaId: drivePastaIdCache };
  }

  // ---------- Grava\u00e7\u00e3o real das marca\u00e7\u00f5es no PDF via pdf-lib ----------
  async function aplicarMarcacoesNoPdf(basePdfBytes, marcacoes, PDFLib) {
    const lib = PDFLib || global.PDFLib;
    if (!lib || !lib.PDFDocument) throw new Error('Biblioteca pdf-lib indispon\u00edvel.');
    const bytes = await paraUint8(basePdfBytes);
    const pdfDoc = await lib.PDFDocument.load(bytes);
    const pages = pdfDoc.getPages();
    const lista = Array.isArray(marcacoes) ? marcacoes : [];

    for (const ann of lista) {
      if (!ann || !ann.pagina) continue;
      const page = pages[ann.pagina - 1];
      if (!page) continue;
      const { width, height } = page.getSize();
      const c = hexParaRgb(ann.cor || '#FACC15');
      const corRgb = lib.rgb(c.r, c.g, c.b);

      if (ann.tipo === 'highlight' && Array.isArray(ann.rects)) {
        for (const r of ann.rects) {
          const rx = Math.max(0, Number(r.x) || 0) * width;
          const rw = Math.max(0.002, Number(r.w) || 0) * width;
          const rh = Math.max(0.004, Number(r.h) || 0) * height;
          const ry = height - (Number(r.y) || 0) * height - rh;
          page.drawRectangle({
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            color: corRgb,
            opacity: 0.34,
            borderWidth: 0,
          });
        }
      } else if (ann.tipo === 'underline' && Array.isArray(ann.rects)) {
        for (const r of ann.rects) {
          const rx = Math.max(0, Number(r.x) || 0) * width;
          const rw = Math.max(0.002, Number(r.w) || 0) * width;
          const rh = Math.max(0.004, Number(r.h) || 0) * height;
          const ry = height - (Number(r.y) || 0) * height - rh;
          page.drawLine({
            start: { x: rx, y: ry },
            end: { x: rx + rw, y: ry },
            thickness: 2,
            color: corRgb,
            opacity: 0.92,
          });
        }
      } else if (ann.tipo === 'ink' && Array.isArray(ann.pontos) && ann.pontos.length > 1) {
        for (let i = 1; i < ann.pontos.length; i++) {
          const p0 = ann.pontos[i - 1],
            p1 = ann.pontos[i];
          page.drawLine({
            start: { x: p0[0] * width, y: height - p0[1] * height },
            end: { x: p1[0] * width, y: height - p1[1] * height },
            thickness: 2.2,
            color: corRgb,
            opacity: 0.88,
          });
        }
      } else if (ann.tipo === 'note' && ann.nota) {
        const nx = Math.min(0.95, Math.max(0.02, Number(ann.x) || 0.85)) * width;
        const ny = height - Math.min(0.95, Math.max(0.02, Number(ann.y) || 0.15)) * height;
        page.drawRectangle({
          x: nx - 7,
          y: ny - 7,
          width: 14,
          height: 14,
          color: lib.rgb(0.98, 0.8, 0.08),
          borderColor: lib.rgb(0.7, 0.45, 0.02),
          borderWidth: 1,
          opacity: 0.92,
        });
        if (lib.PDFName && lib.PDFString && lib.PDFArray) {
          const annotDict = pdfDoc.context.obj({
            Type: lib.PDFName.of('Annot'),
            Subtype: lib.PDFName.of('Text'),
            Rect: [nx - 10, ny - 10, nx + 10, ny + 10],
            Contents: (lib.PDFHexString?.fromText || lib.PDFString.of)(String(ann.nota).slice(0, 1200)),
            T: lib.PDFString.of('Gabaritei OS'),
            Name: lib.PDFName.of('Comment'),
            C: [0.98, 0.8, 0.08],
          });
          const annotRef = pdfDoc.context.register(annotDict);
          let annots = page.node.lookup(lib.PDFName.of('Annots'));
          if (!annots) {
            annots = pdfDoc.context.obj([]);
            page.node.set(lib.PDFName.of('Annots'), annots);
          }
          if (typeof annots.push === 'function') annots.push(annotRef);
        }
      }
    }
    return pdfDoc.save();
  }

  global.GabariteiMateriais = {
    PASTA_RAIZ,
    PASTA_MATERIAIS,
    novoId,
    criarMaterial,
    urlMaterialSegura,
    extrairSubtopicosPaginas,
    paginaInicialDoVinculo,
    vincularMaterial,
    vincularDoDrive,
    desvincularMaterial,
    contarPlanosVinculados,
    materiaisDoTopico,
    registrarLeitura,
    progressoLeitura,
    salvarPdfLocal,
    lerPdfLocal,
    removerPdfLocal,
    criarClienteDrive,
    driveConectado,
    identificarUsuarioDrive,
    resumoLocal,
    assinaturaPdf,
    relevancia,
    enviarVersao,
    marcarPendente,
    pendencia,
    confirmacaoLocal: mat => idbGet('confirmacao:' + mat.id),
    sincronizarMaterial,
    definirSessaoDrive,
    obterSessaoDrive,
    aplicarMarcacoesNoPdf,
  };
})(typeof window === 'undefined' ? globalThis : window);

(function (global) {
  'use strict';

  const API = 'https://notebook.googleapis.com';
  const SITE = 'https://notebook.google.com';
  const LIMITE_PDF = 200 * 1024 * 1024;
  const notebookId = /^notebooks\/([a-zA-Z0-9_-]+)$/;
  const fonteId = /^notebooks\/[a-zA-Z0-9_-]+\/sources\/[a-zA-Z0-9_-]+$/;

  function render({ emDialogo = false } = {}) {
    const classe = emDialogo ? 'notebook-pdf' : 'card notebook-pdf';
    return '<section class="' + classe + '" aria-labelledby="notebook-pdf-titulo">' +
      '<h2 id="notebook-pdf-titulo">Enviar PDF ao NotebookLM</h2>' +
      '<p>Adicione o PDF a um caderno da sua conta Google pessoal para estudar no Gemini Notebook.</p>' +
      '<button type="button" class="botao" data-notebook-conectar>Conectar conta Google</button> ' +
      '<a href="' + SITE + '" target="_blank" rel="noopener noreferrer">Abrir Gemini Notebook</a>' +
      '<form data-notebook-form hidden>' +
      '<label for="notebook-pdf-caderno">Caderno de destino</label><select id="notebook-pdf-caderno"></select>' +
      '<div data-notebook-novo hidden><label for="notebook-pdf-nome">Nome do novo caderno</label>' +
      '<input id="notebook-pdf-nome" maxlength="120" placeholder="Ex.: Colégio Pedro II"></div>' +
      '<div data-notebook-preselecionado class="notebook-preselecionado" hidden></div>' +
      '<label for="notebook-pdf-arquivo">Arquivos PDF (até 200 MiB cada)</label>' +
      '<input id="notebook-pdf-arquivo" type="file" multiple accept="application/pdf,.pdf">' +
      '<button type="submit" class="botao">Enviar PDF</button></form>' +
      '<p role="status" aria-live="polite" data-notebook-status></p>' +
      '<a hidden target="_blank" rel="noopener noreferrer" data-notebook-abrir>Abrir caderno</a></section>';
  }

  function criarCliente(token, request = global.fetch.bind(global)) {
    async function chamar(caminho, { method = 'GET', body, tipo } = {}) {
      const headers = { Authorization: 'Bearer ' + token };
      if (tipo) headers['Content-Type'] = tipo;
      const resposta = await request(API + caminho, { method, headers, body, redirect: 'error', cache: 'no-store' });
      const json = await resposta.json().catch(() => ({}));
      if (resposta.ok) return json;
      const erro = new Error('O Google não aceitou a operação. Confira a conta e tente novamente.');
      erro.status = resposta.status;
      const motivos = (json.error?.details || []).map(item => item.reason);
      if (resposta.status === 401) erro.message = 'A conexão expirou. Conecte sua conta novamente.';
      else if (motivos.includes('SERVICE_DISABLED')) erro.message = 'A API do Gemini Notebook precisa ser ativada no projeto do Gabaritei.';
      else if (motivos.includes('WORKSPACE_ACCOUNT_NOT_SUPPORTED')) erro.message = 'Use uma conta Google pessoal. Contas de trabalho e escola ainda estão fora da prévia.';
      else if (resposta.status === 404) erro.message = 'Abra o Gemini Notebook uma vez e confira se a mesma conta tem acesso ao caderno.';
      else if (resposta.status === 429) erro.message = 'O limite temporário do Google foi atingido. Tente mais tarde.';
      throw erro;
    }

    return {
      async listar() {
        const cadernos = [];
        let pagina = '';
        do {
          const params = new URLSearchParams({ pageSize: '100' });
          if (pagina) params.set('pageToken', pagina);
          const dados = await chamar('/v1/notebooks?' + params);
          cadernos.push(...(dados.notebooks || []).filter(item => notebookId.test(item.name)));
          pagina = dados.nextPageToken;
        } while (pagina);
        return cadernos;
      },
      criar(nome) {
        return chamar('/v1/notebooks', { method: 'POST', tipo: 'application/json', body: JSON.stringify({ displayName: nome }) });
      },
      enviar(caderno, arquivo) {
        if (!notebookId.test(caderno)) throw new Error('Selecione um caderno válido.');
        const params = new URLSearchParams({ uploadType: 'media', 'source.displayName': arquivo.name.slice(0, 500) });
        return chamar('/upload/v1/' + caderno + '/sources:upload?' + params, { method: 'POST', body: arquivo, tipo: 'application/pdf' });
      },
      fonte(nome) {
        if (!fonteId.test(nome)) throw new Error('O Google não retornou uma fonte válida.');
        return chamar('/v1/' + nome);
      }
    };
  }

  function ligar(raiz, autorizar, opcoes) {
    const painel = raiz.querySelector('.notebook-pdf');
    if (!painel) return null;
    const cfg = opcoes || {};
    const conectar = painel.querySelector('[data-notebook-conectar]');
    const form = painel.querySelector('[data-notebook-form]');
    const novo = painel.querySelector('[data-notebook-novo]');
    const status = painel.querySelector('[data-notebook-status]');
    const abrir = painel.querySelector('[data-notebook-abrir]');
    const preEl = painel.querySelector('[data-notebook-preselecionado]');
    const caderno = form.querySelector('select');
    const nome = novo.querySelector('input');
    const arquivo = form.querySelector('input[type=file]');
    let cliente;
    let arquivoPreSelecionado = null, lote = [], preferido = '';
    function definirLote(arquivos, destino) {
      lote = arquivos;
      preferido = destino || '';
      if (preEl) preEl.textContent = arquivos.map(a => a.name).join(' · ');
      if (preferido && [...caderno.options].some(o=>o.value === preferido)) {
        caderno.value = preferido;
        atualizarDestino();
      }
    }
    function avisar(msg, erro) {
      status.textContent = msg;
      if (typeof cfg.onStatus === 'function' && msg) cfg.onStatus(msg, !!erro);
    }
    function definirArquivo(file) {
      lote = []; preferido = '';
      arquivo.value = '';
      arquivoPreSelecionado = file || null;
      if (preEl) {
        if (arquivoPreSelecionado) {
          preEl.hidden = false;
          preEl.textContent = 'PDF pronto para envio: ' + arquivoPreSelecionado.name;
        } else {
          preEl.hidden = true;
          preEl.textContent = '';
        }
      }
    }
    function atualizarDestino() {
      novo.hidden = !!caderno.value;
      nome.required = !caderno.value;
    }
    function opcao(valor, texto) {
      const item = painel.ownerDocument.createElement('option');
      item.value = valor;
      item.textContent = texto;
      return item;
    }

    caderno.addEventListener('change', atualizarDestino);
    conectar.addEventListener('click', async () => {
      conectar.disabled = true;
      form.hidden = true;
      abrir.hidden = true;
      status.textContent = 'Aguardando autorização do Google…';
      try {
        cliente = criarCliente(await autorizar());
        const cadernos = await cliente.listar();
        caderno.replaceChildren(...cadernos.map(item => opcao(item.name, item.displayName || 'Caderno sem título')), opcao('', 'Criar novo caderno'));
        if(preferido && [...caderno.options].some(o=>o.value===preferido))caderno.value=preferido;
        atualizarDestino();
        form.hidden = false;
        status.textContent = '';
        caderno.focus();
      } catch (erro) {
        status.textContent = erro.message || 'Não foi possível conectar ao Google.';
      } finally {
        conectar.disabled = false;
      }
    });

    form.addEventListener('submit', async evento => {
      evento.preventDefault();
      abrir.hidden = true;
      const pdfs = arquivo.files.length ? Array.from(arquivo.files) : lote.length ? lote : [arquivoPreSelecionado];
      if (pdfs.some(pdf => !pdf || !/\.pdf$/i.test(pdf.name) || !pdf.size || pdf.size > LIMITE_PDF)) {
        avisar('Selecione um PDF válido de até 200 MiB.', true);
        return;
      }
      const titulo = nome.value.trim();
      if (!caderno.value && !titulo) { nome.focus(); return; }
      const campos = [...form.elements, conectar];
      campos.forEach(campo => { campo.disabled = true; });
      let recebidos = 0, prontos = 0, falhas = 0;
      try {
        let destino = caderno.value;
        if (!destino) {
          status.textContent = 'Criando o caderno…';
          const criado = await cliente.criar(titulo);
          destino = criado.name;
          if (!notebookId.test(destino)) throw new Error('O Google não retornou um caderno válido.');
          caderno.insertBefore(opcao(destino, criado.displayName || titulo), caderno.lastElementChild);
          caderno.value = destino;
          atualizarDestino();
        }
        abrir.href = SITE + '/notebook/' + notebookId.exec(destino)[1];
        abrir.hidden = false;
        for (const pdf of pdfs) {
          if (!painel.isConnected) break;
          status.textContent = 'Enviando ' + (recebidos + 1) + '/' + pdfs.length + ' · ' + pdf.name;
          const resposta = await cliente.enviar(destino, pdf);
          recebidos++;
          let fonte = resposta.source;
          for (let tentativa = 0; painel.isConnected && fonte?.state === 'PROCESSING' && tentativa < 5; tentativa++) {
            await new Promise(resolve => global.setTimeout(resolve, 1500));
            if (!painel.isConnected) return;
            fonte = await cliente.fonte(fonte.name);
          }
          if (fonte?.state === 'FAILED') falhas++;
          else {
            if (fonte?.state === 'ACTIVE') prontos++;
            cfg.onRecebido?.(pdf, abrir.href, fonte?.state || 'PROCESSING');
          }
        }
        definirArquivo(null);
        avisar(recebidos + ' enviado(s) · ' + prontos + ' pronto(s) · ' + falhas + ' falha(s) · ' +
          (recebidos - prontos - falhas) + ' a conferir no caderno.', falhas > 0);
      } catch (erro) {
        if (recebidos) definirArquivo(null);
        avisar(recebidos + '/' + pdfs.length + ' recebido(s). Confira o caderno antes de reenviar. ' + erro.message, true);
      } finally {
        campos.forEach(campo => { campo.disabled = false; });
      }
    });
    return { definirArquivo, definirLote };
  }

  global.GabariteiNotebook = { render, ligar, criarCliente };
})(typeof window === 'undefined' ? globalThis : window);

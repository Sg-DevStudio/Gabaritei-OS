(function(){
  'use strict';
  let aberto = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function confirmar(options) {
    if (aberto) return Promise.resolve(false);
    return new Promise(resolve => {
      const anterior = document.activeElement;
      const el = document.createElement('dialog');
      aberto = el;
      el.className = 'estudo-dialogo';
      el.setAttribute('aria-labelledby', 'estudo-dialogo-titulo');
      el.setAttribute('aria-describedby', 'estudo-dialogo-texto');
      el.innerHTML =
        '<h2 id="estudo-dialogo-titulo">' + esc(options.titulo || 'Confirmar ação') + '</h2>' +
        '<p id="estudo-dialogo-texto">' + esc(options.texto || '') + '</p>' +
        '<div class="estudo-dialogo-acoes">' +
          '<button type="button" class="botao-quieto" data-cancelar>' + esc(options.cancelar || 'Cancelar') + '</button>' +
          '<button type="button" class="botao' + (options.perigo ? ' estudo-perigo' : '') + '" data-confirmar>' + esc(options.acao || 'Continuar') + '</button>' +
        '</div>';
      let concluido = false;
      function terminar(value) {
        if (concluido) return;
        concluido = true;
        try { el.close(); } catch (_) {}
        el.remove();
        if (aberto === el) aberto = null;
        if (anterior && anterior.isConnected) anterior.focus();
        resolve(value);
      }
      el.querySelector('[data-cancelar]').onclick = () => terminar(false);
      el.querySelector('[data-confirmar]').onclick = () => terminar(true);
      el.oncancel = e => { e.preventDefault(); terminar(false); };
      document.body.appendChild(el);
      el.showModal();
      el.querySelector('[data-confirmar]').focus();
    });
  }

  function solicitar(options) {
    if (aberto) return Promise.resolve(null);
    const campos = Array.isArray(options.campos) && options.campos.length
      ? options.campos
      : [{
          id: 'valor',
          label: options.label || '',
          valor: options.valor || '',
          placeholder: options.placeholder || '',
          tipo: options.tipo || 'text',
          multiline: !!options.multiline,
          obrigatorio: options.obrigatorio !== false,
          max: options.max || 500
        }];
    return new Promise(resolve => {
      const anterior = document.activeElement;
      const el = document.createElement('dialog');
      aberto = el;
      el.className = 'estudo-dialogo estudo-dialogo-form';
      el.setAttribute('aria-labelledby', 'estudo-dialogo-titulo');
      const camposHtml = campos.map((c, idx) => {
        const cid = 'ed-campo-' + idx;
        const maxAttr = c.max ? ' maxlength="' + Number(c.max) + '"' : '';
        const phAttr = c.placeholder ? ' placeholder="' + esc(c.placeholder) + '"' : '';
        const reqAttr = c.obrigatorio ? ' required' : '';
        const controle = c.multiline
          ? '<textarea id="' + cid + '" name="' + esc(c.id) + '" rows="3"' + maxAttr + phAttr + reqAttr + '>' + esc(c.valor || '') + '</textarea>'
          : '<input id="' + cid + '" name="' + esc(c.id) + '" type="' + esc(c.tipo || 'text') + '" value="' + esc(c.valor || '') + '"' + maxAttr + phAttr + reqAttr + '>';
        return '<label class="estudo-dialogo-campo" for="' + cid + '">' +
          (c.label ? '<span>' + esc(c.label) + '</span>' : '') + controle + '</label>';
      }).join('');
      el.innerHTML =
        '<form novalidate>' +
          '<h2 id="estudo-dialogo-titulo">' + esc(options.titulo || 'Informar dados') + '</h2>' +
          (options.texto ? '<p class="estudo-dialogo-sub">' + esc(options.texto) + '</p>' : '') +
          '<div class="estudo-dialogo-campos">' + camposHtml + '</div>' +
          '<p class="estudo-dialogo-erro" data-erro role="alert" hidden></p>' +
          '<div class="estudo-dialogo-acoes">' +
            '<button type="button" class="botao-quieto" data-cancelar>' + esc(options.cancelar || 'Cancelar') + '</button>' +
            '<button type="submit" class="botao" data-confirmar>' + esc(options.acao || 'Salvar') + '</button>' +
          '</div>' +
        '</form>';
      let concluido = false;
      function terminar(value) {
        if (concluido) return;
        concluido = true;
        try { el.close(); } catch (_) {}
        el.remove();
        if (aberto === el) aberto = null;
        if (anterior && anterior.isConnected) anterior.focus();
        resolve(value);
      }
      const form = el.querySelector('form');
      const erroEl = el.querySelector('[data-erro]');
      el.querySelector('[data-cancelar]').onclick = () => terminar(null);
      el.oncancel = e => { e.preventDefault(); terminar(null); };
      form.onsubmit = e => {
        e.preventDefault();
        const dados = {};
        for (const c of campos) {
          const inp = form.elements.namedItem(c.id);
          const v = inp ? String(inp.value || '').trim() : '';
          if (c.obrigatorio && !v) {
            erroEl.textContent = c.erroVazio || 'Preencha o campo obrigatório.';
            erroEl.hidden = false;
            inp && inp.focus();
            return;
          }
          dados[c.id] = v;
        }
        if (typeof options.validar === 'function') {
          const msg = options.validar(dados);
          if (msg) {
            erroEl.textContent = msg;
            erroEl.hidden = false;
            return;
          }
        }
        terminar(Array.isArray(options.campos) ? dados : dados.valor);
      };
      document.body.appendChild(el);
      el.showModal();
      const first = form.querySelector('input, textarea');
      if (first) {
        first.focus();
        if (typeof first.select === 'function' && first.value) first.select();
      }
    });
  }

  window.EstudoDialogo = {
    confirmar,
    solicitar,
    fechar: () => { if (aberto) aberto.querySelector('[data-cancelar]')?.click(); }
  };
})();

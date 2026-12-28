/* ============================================================
   firebase-sync.js - sincronizacao real via Firebase.
   Mantem o app estatico no GitHub Pages usando o SDK modular via CDN.
   ============================================================ */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut
} from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  limit,
  orderBy,
  getFirestore,
  onSnapshot,
  deleteField,
  deleteDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc
} from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import {
  getFunctions,
  httpsCallable
} from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-functions.js';
import {
  getMessaging,
  getToken,
  deleteToken,
  isSupported as isMessagingSupported
} from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-messaging.js';

const firebaseConfig = {
  apiKey: 'AIzaSyBAxmw7gFkMk0aPwIGHQblo5nLFz8fKKnU',
  authDomain: 'app-gestao-estudos.firebaseapp.com',
  projectId: 'app-gestao-estudos',
  storageBucket: 'app-gestao-estudos.firebasestorage.app',
  messagingSenderId: '450464644014',
  appId: '1:450464644014:web:150b9f8683842de10c663f',
  measurementId: 'G-91KNPS0E1R'
};

const CHAVE_DISPOSITIVO = 'estudos.firebase.dispositivo';
const FOLGA_RELOGIO_MS = 1000;
const DEBOUNCE_ENVIO_MS = 350;
const LIMITE_DOCUMENTO_REMOTO_BYTES = 850 * 1024;
const FUSO_APP = 'America/Sao_Paulo';

// Chave VAPID do Web Push (Firebase Console → Cloud Messaging → "Web Push
// certificates"). Enquanto estiver vazia, os lembretes push ficam DESLIGADOS
// e o app funciona normalmente — basta colar a chave aqui para ativar.
const VAPID_KEY = '';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// Região fixa, igual à definida na Cloud Function (setGlobalOptions).
const functions = getFunctions(app, 'us-central1');
const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/drive.file');
const refCatalogo = doc(db, 'public', 'catalogo');
const pedidosCollection = collection(db, 'pedidosEdital');

let opcoes = null;
let usuario = null;
let configuracaoIAPessoal = null;
let refEstado = null;
let cancelarSnapshot = null;
let envioPendente = null;
let enviando = false;
let estadoPendenteGravacao = null;
let promessaGravacao = null;
let snapshotPendenteDuranteEnvio = false;
let reconciliando = false;
let reconciliarDepois = false;
let tokenPushAtual = null;
let tokenPushUid = null;
let numeroChunksAtuais = 0;
let ultimoErroGravacao = null;
// Cache em memória da última revisão remota confirmada nesta sessão.
// Evita baixar novamente todos os chunks quando o documento principal (current)
// mantém o mesmo rev, syncGeneration e updatedAt.
let ultimoRemotoConfirmado = null;
// true depois que esta sessão conseguiu LER a nuvem ao menos uma vez. Antes
// disso, nenhum envio direto (agendarEnvio/flush) pode subir: um aparelho com
// cópia local antiga que gravasse antes de reconciliar sobrescreveria (sem
// mescla) o plano atual dos outros aparelhos.
let reconciliadoOk = false;
let aplicandoRemoto = false;
let retryReconciliacao = null;
let tentativasReconciliacao = 0;
let statusAtual = {
  // 'autenticando' = ainda nao sabemos se ha sessao salva; evita piscar a tela de login
  estado: 'autenticando',
  texto: 'Verificando sua sessão…',
  fonte: 'Firebase',
  usuario: null
};

function idDispositivo() {
  let id = localStorage.getItem(CHAVE_DISPOSITIVO);
  if (!id) {
    id = 'fb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    localStorage.setItem(CHAVE_DISPOSITIVO, id);
  }
  return id;
}

function dataMs(valor) {
  const n = Date.parse(valor || '');
  return Number.isFinite(n) ? n : 0;
}

function atualizadoEm(state) {
  return state && state.config ? state.config.atualizadoEm : null;
}

function revDe(state) {
  return (state && state.config && parseInt(state.config.rev, 10)) || 0;
}

function geracaoDe(state) {
  if (window.Store && window.Store.geracaoSync) return window.Store.geracaoSync(state);
  return state && state.config && state.config.syncGeneration
    ? String(state.config.syncGeneration)
    : '';
}

function geracaoFoiEscolhida(state) {
  return geracaoDe(state).indexOf('principal-') === 0;
}

function novaGeracaoAutomatica() {
  return 'auto-' + Date.now().toString(36) + '-' + idDispositivo().slice(-12) +
    '-' + Math.random().toString(36).slice(2, 7);
}

// Decide quem é a base da mescla: rev (contador de edições, monotônico e imune
// a relógio errado) manda; timestamps só desempatam revs iguais (estados antigos
// sem rev caem nos timestamps, como antes). Empate total → remoto ganha.
function remotoEhMaisNovo(remotoState, localState, remotoMs, localMs) {
  const rR = revDe(remotoState), rL = revDe(localState);
  if (rR !== rL) return rR > rL;
  return remotoMs >= localMs;
}

function temDados(state) {
  return window.Store && window.Store.temDados(state);
}

function temLapides(state) {
  const config = state && state.config;
  if (!config) return false;
  return !!config.apagadoEm ||
    (Array.isArray(config.removidos) && config.removidos.length > 0) ||
    (config.planosExcluidos && Object.keys(config.planosExcluidos).length > 0);
}

function definirStatus(estado, texto, extra) {
  statusAtual = Object.assign({
    estado,
    texto,
    fonte: usuario ? 'Firebase Firestore' : 'Firebase',
    usuario: usuario ? { email: usuario.email, nome: usuario.displayName, uid: usuario.uid } : null,
    ultima: new Date().toISOString()
  }, extra || {});
  if (opcoes && opcoes.aoStatus) opcoes.aoStatus(statusAtual);
}

function codecRemoto() {
  if (!window.RemoteStateCodec) throw new Error('Codec de sincronização não carregado.');
  return window.RemoteStateCodec;
}

function refParteEstado(prefixo, indice, userId) {
  return doc(db, 'users', userId || usuario.uid, 'state', codecRemoto().idParte(prefixo, indice));
}

async function lerEstadoDoDocumento(dados, prefixo, lerDocumento) {
  if (!dados) return null;
  const userId = usuario.uid;
  if (dados.formato === codecRemoto().FORMATO) {
    const quantidade = parseInt(dados.chunks, 10);
    if (!Number.isFinite(quantidade) || quantidade < 1 || quantidade > codecRemoto().MAX_PARTES) {
      throw new Error('Metadados do estado remoto são inválidos.');
    }
    const ler = typeof lerDocumento === 'function' ? lerDocumento : getDoc;
    const snaps = await Promise.all(Array.from({ length: quantidade }, function (_, indice) {
      return ler(refParteEstado(prefixo, indice, userId));
    }));
    const partes = snaps.map(function (snap, indice) {
      const parte = snap.exists() ? (snap.data() || {}) : {};
      if (typeof parte.payload !== 'string' ||
          parseInt(parte.index, 10) !== indice ||
          parseInt(parte.rev, 10) !== parseInt(dados.rev, 10)) {
        throw new Error('Uma parte do estado remoto está ausente ou corrompida.');
      }
      return parte.payload;
    });
    return codecRemoto().decodificar(partes);
  }
  return dados.state || null; // formato legado (documento único)
}

async function normalizarRemoto(dados, prefixo, lerDocumento) {
  const estado = await lerEstadoDoDocumento(dados, prefixo || 'current', lerDocumento);
  if (!estado) return null;
  return {
    state: window.Store.normalizar(estado),
    updatedAt: dados.updatedAt || atualizadoEm(estado),
    clientId: dados.clientId || null
  };
}

function aplicarRemoto(remoteState, silencioso) {
  aplicandoRemoto = true;
  try {
    if (opcoes && opcoes.aplicarEstado) opcoes.aplicarEstado(remoteState, silencioso);
  } finally {
    aplicandoRemoto = false;
  }
}

function tamanhoUtf8(valor) {
  const texto = JSON.stringify(valor);
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(texto).length;
  return unescape(encodeURIComponent(texto)).length;
}

function validarTamanhoRemoto(valor, rotulo) {
  const bytes = tamanhoUtf8(valor);
  if (bytes > LIMITE_DOCUMENTO_REMOTO_BYTES) {
    throw new Error((rotulo || 'Dados') + ' ocupam ' + Math.ceil(bytes / 1024) +
      ' KB e ultrapassam o limite seguro de sincronização. Remova imagens grandes ou exporte um backup.');
  }
  return bytes;
}

function prepararEstadoRemoto(state) {
  const limpo = window.Store.paraPersistencia
    ? window.Store.paraPersistencia(state)
    : JSON.parse(JSON.stringify(window.Store.normalizar(state)));
  delete limpo.plano;
  delete limpo.disciplinas;
  delete limpo.cronogramas;
  delete limpo.links;
  return limpo;
}

function resumoEstado(state) {
  return {
    registros: window.Store.contarRegistros(state),
    planos: Array.isArray(state && state.planos) ? state.planos.length : 0
  };
}

function metadadosParticionadosValidos(dados) {
  if (!dados || dados.formato !== codecRemoto().FORMATO) return false;
  const rev = parseInt(dados.rev, 10);
  return Number.isFinite(rev) && rev > 0 &&
    typeof dados.syncGeneration === 'string' && dados.syncGeneration.length > 0 &&
    typeof dados.updatedAt === 'string' && dados.updatedAt.length > 0;
}

function cacheRemotoCompativel(uid, dados) {
  if (!ultimoRemotoConfirmado || !uid || ultimoRemotoConfirmado.uid !== uid) return false;
  if (!metadadosParticionadosValidos(dados)) return false;
  return ultimoRemotoConfirmado.rev === parseInt(dados.rev, 10) &&
    ultimoRemotoConfirmado.syncGeneration === dados.syncGeneration &&
    ultimoRemotoConfirmado.updatedAt === dados.updatedAt;
}

function localCompativelComMetadados(local, dados) {
  if (!local || !metadadosParticionadosValidos(dados)) return false;
  if (revDe(local) !== parseInt(dados.rev, 10)) return false;
  if (geracaoDe(local) !== dados.syncGeneration) return false;
  if (atualizadoEm(local) !== dados.updatedAt) return false;
  const resumoRemoto = dados.resumo;
  if (!resumoRemoto || !Number.isFinite(resumoRemoto.registros) || !Number.isFinite(resumoRemoto.planos)) {
    return false;
  }
  const resumoLocal = resumoEstado(local);
  return resumoLocal.registros === resumoRemoto.registros && resumoLocal.planos === resumoRemoto.planos;
}

function registrarRemotoConfirmado(uid, dados, state, chunks) {
  if (!uid || !state) {
    ultimoRemotoConfirmado = null;
    return;
  }
  const rev = revDe(state);
  const syncGeneration = geracaoDe(state);
  const updatedAt = (dados && dados.updatedAt) || atualizadoEm(state) || '';
  if (rev > 0 && syncGeneration && updatedAt) {
    ultimoRemotoConfirmado = {
      uid,
      rev,
      syncGeneration,
      updatedAt,
      clientId: (dados && dados.clientId) || null,
      chunks: parseInt(chunks, 10) || 0,
      state
    };
  } else {
    ultimoRemotoConfirmado = null;
  }
}

// Resolve o estado que uma gravação pode publicar sem apagar o trabalho de outro
// aparelho. Esta decisão roda DENTRO da transação, depois de reler a versão mais
// recente do Firestore; portanto dois envios simultâneos são serializados e o
// segundo sempre incorpora o primeiro antes de confirmar.
function estadoCanonicoParaGravacao(localState, remoto, jaClonado) {
  const local = jaClonado
    ? localState
    : window.Store.normalizar(JSON.parse(JSON.stringify(localState)));
  if (!remoto || !remoto.state) return local;

  const remotoState = remoto.state;
  const geracaoRemota = geracaoDe(remotoState);
  const geracaoLocal = geracaoDe(local);
  // A escolha já feita pelo proprietário desta conta continua soberana. Para as
  // demais contas, o marcador é apenas interno: estados de gerações diferentes
  // seguem a mescla normal e convergem sem pedir nenhuma decisão ao usuário.
  if (geracaoRemota && geracaoRemota !== geracaoLocal) {
    if (geracaoFoiEscolhida(remotoState)) {
      return window.Store.adotarGeracaoOficial(remotoState, local);
    }
    local.config.syncGeneration = geracaoRemota;
    if (remotoState.config && remotoState.config.syncGenerationCreatedAt) {
      local.config.syncGenerationCreatedAt = remotoState.config.syncGenerationCreatedAt;
    }
  }
  const localMs = dataMs(atualizadoEm(local));
  const remotoMs = dataMs(atualizadoEm(remotoState) || remoto.updatedAt);
  const apagadoLocalMs = dataMs(local.config && local.config.apagadoEm);
  const apagadoRemotoMs = dataMs(remotoState.config && remotoState.config.apagadoEm);

  // Exclusão total explícita vence uma cópia anterior, mas nunca um trabalho
  // comprovadamente posterior feito em outro aparelho.
  if (apagadoLocalMs && apagadoLocalMs > remotoMs + FOLGA_RELOGIO_MS &&
      apagadoLocalMs >= apagadoRemotoMs) {
    return local;
  }
  if (apagadoRemotoMs && apagadoRemotoMs > localMs + FOLGA_RELOGIO_MS &&
      apagadoRemotoMs > apagadoLocalMs) {
    return remotoState;
  }

  const localTemDados = temDados(local);
  const remotoTemDados = temDados(remotoState);
  if (!localTemDados && remotoTemDados && !temLapides(local)) return remotoState;
  if (localTemDados && !remotoTemDados && !temLapides(remotoState)) return local;

  const remotoGanha = remotoEhMaisNovo(remotoState, local, remotoMs, localMs);
  return window.Store.mesclarEstados(
    remotoGanha ? remotoState : local,
    remotoGanha ? local : remotoState
  );
}

function gravarPartesNoLote(lote, prefixo, estadoLimpo, apagarAte) {
  const codificado = codecRemoto().codificar(estadoLimpo);
  codificado.partes.forEach(function (payload, indice) {
    lote.set(refParteEstado(prefixo, indice), {
      payload,
      index: indice,
      rev: revDe(estadoLimpo),
      savedAt: serverTimestamp()
    });
  });
  const limiteLimpeza = Math.min(
    codecRemoto().MAX_PARTES,
    Math.max(codificado.partes.length, parseInt(apagarAte, 10) || 0)
  );
  for (let indice = codificado.partes.length; indice < limiteLimpeza; indice++) {
    lote.delete(refParteEstado(prefixo, indice));
  }
  return codificado;
}

async function gravarEstadoTransacional(stateLimpo) {
  const referenciaGravacao = refEstado;
  const usuarioGravacao = usuario;
  function validarConta() {
    if (referenciaGravacao !== refEstado || usuarioGravacao !== usuario) {
      throw new Error('A conta mudou durante a sincronização.');
    }
  }
  return runTransaction(db, async function (transacao) {
    validarConta();
    const snap = await transacao.get(refEstado);
    validarConta();
    const dadosRemotos = snap.exists() ? (snap.data() || {}) : null;
    const chunksAnteriores = dadosRemotos && dadosRemotos.formato === codecRemoto().FORMATO
      ? (parseInt(dadosRemotos.chunks, 10) || 0)
      : 0;
    // Se o documento principal (já travado por esta transação) continua na mesma
    // revisão confirmada em memória, reaproveitamos o estado remoto sem reler
    // todos os chunks pela rede. Havendo escrita concorrente de outro aparelho,
    // rev/updatedAt mudam e lemos os chunks dentro da transação normalmente.
    const remoto = dadosRemotos
      ? (cacheRemotoCompativel(usuarioGravacao.uid, dadosRemotos)
        ? {
          state: ultimoRemotoConfirmado.state,
          updatedAt: dadosRemotos.updatedAt,
          clientId: dadosRemotos.clientId || null
        }
        : await normalizarRemoto(dadosRemotos, 'current', function (referencia) {
          return transacao.get(referencia);
        }))
      : null;

    validarConta();
    const canonico = estadoCanonicoParaGravacao(stateLimpo, remoto, !remoto);
    if (!canonico.config) canonico.config = {};
    const agora = new Date().toISOString();
    if (!geracaoDe(canonico)) {
      canonico.config.syncGeneration = novaGeracaoAutomatica();
      canonico.config.syncGenerationCreatedAt = agora;
    }
    canonico.config.rev = Math.max(revDe(stateLimpo), revDe(remoto && remoto.state)) + 1;
    canonico.config.atualizadoEm = agora;
    const canonicoLimpo = prepararEstadoRemoto(canonico);
    const codificado = gravarPartesNoLote(
      transacao,
      'current',
      canonicoLimpo,
      chunksAnteriores
    );
    transacao.set(refEstado, {
      formato: codificado.formato,
      chunks: codificado.partes.length,
      updatedAt: atualizadoEm(canonicoLimpo),
      clientId: idDispositivo(),
      syncGeneration: geracaoDe(canonicoLimpo),
      rev: revDe(canonicoLimpo),
      resumo: resumoEstado(canonicoLimpo),
      savedAt: serverTimestamp()
    });
    return {
      state: canonicoLimpo,
      chunks: codificado.partes.length
    };
  }, { maxAttempts: 5 });
}

function gravarRemoto(state) {
  if (!refEstado || !usuario || aplicandoRemoto) return Promise.resolve();
  // Salvaguarda contra perda de dados multi-dispositivo: um estado local SEM
  // dados (recém-carregado/cache limpo tem atualizadoEm = agora, logo "mais
  // novo" que a nuvem) NÃO pode sobrescrever uma nuvem que tem dados. A única
  // exceção é uma exclusão explícita do usuário, marcada por config.apagadoEm
  // — aí o vazio deve mesmo propagar. Sem isso, um aparelho zerado apagava o
  // plano de todos os outros.
  if (!temDados(state) && !temLapides(state)) return Promise.resolve();
  // Coalesce gravações concorrentes: enquanto uma está em voo, guardamos somente
  // o estado mais recente para o próximo ciclo. Isso impede uma requisição antiga,
  // mais lenta, de terminar por último e regredir o documento inteiro.
  estadoPendenteGravacao = state;
  if (promessaGravacao) return promessaGravacao;
  const referenciaGravacao = refEstado;
  const usuarioGravacao = usuario;
  const mesmaConta = () => referenciaGravacao === refEstado && usuarioGravacao === usuario;
  promessaGravacao = (async function () {
    enviando = true;
    ultimoErroGravacao = null;
    definirStatus('enviando', 'Enviando para a nuvem');
    try {
      while (estadoPendenteGravacao) {
        const proximo = estadoPendenteGravacao;
        estadoPendenteGravacao = null;
        const stateLimpo = prepararEstadoRemoto(proximo);
        if (!mesmaConta()) return;
        const resultado = await gravarEstadoTransacional(stateLimpo);
        if (!mesmaConta()) return;
        numeroChunksAtuais = resultado.chunks;
        registrarRemotoConfirmado(
          usuarioGravacao.uid,
          { updatedAt: atualizadoEm(resultado.state), clientId: idDispositivo() },
          resultado.state,
          resultado.chunks
        );

        // A transação pode ter encontrado registros enviados por outro aparelho.
        // Trazemos o estado canônico de volta para este dispositivo. Se o usuário
        // editou algo enquanto a transação estava em voo, essa edição fica como
        // base da mescla e entra imediatamente no próximo ciclo de gravação.
        const atual = opcoes && opcoes.obterEstado ? opcoes.obterEstado() : stateLimpo;
        const mudouDuranteEnvio = atual !== proximo && !window.Store.estadosEquivalentes(atual, stateLimpo);
        const canonicoLocal = mudouDuranteEnvio
          ? window.Store.mesclarEstados(atual, resultado.state)
          : resultado.state;
        if (mudouDuranteEnvio || !window.Store.estadosEquivalentes(canonicoLocal, atual)) {
          aplicarRemoto(canonicoLocal, true);
        }
        if (mudouDuranteEnvio && !window.Store.estadosEquivalentes(canonicoLocal, resultado.state)) {
          estadoPendenteGravacao = canonicoLocal;
        }
        talvezSnapshotDiario(resultado.state); // fire-and-forget: nunca atrasa nem quebra o save
      }
      definirStatus('sincronizado', 'Sincronizado com Firebase');
    } catch (e) {
      // A resposta antiga não pode alterar os dados/status da nova sessão.
      if (!mesmaConta()) return;
      estadoPendenteGravacao = null;
      ultimoErroGravacao = e;
      console.error('Falha ao salvar no Firebase.', e);
      definirStatus('erro', e && e.message ? e.message : 'Falha ao salvar no Firebase');
      throw e;
    } finally {
      enviando = false;
      promessaGravacao = null;
      if (!mesmaConta()) {
        if (estadoPendenteGravacao && usuario && refEstado && opcoes) {
          agendarEnvio(opcoes.obterEstado());
        }
      } else if (snapshotPendenteDuranteEnvio) {
        snapshotPendenteDuranteEnvio = false;
        setTimeout(function () { reconciliarComRemoto(true); }, 0);
      }
    }
  })();
  return promessaGravacao;
}

async function reconciliarComRemoto(silencioso, dadosSnapshot) {
  if (!refEstado || !opcoes) return;
  if (reconciliando) {
    reconciliarDepois = true;
    return;
  }
  reconciliando = true;
  const referenciaLida = refEstado;
  const usuarioLido = usuario;
  if (retryReconciliacao) { clearTimeout(retryReconciliacao); retryReconciliacao = null; }
  definirStatus('sincronizando', 'Sincronizando com Firebase');
  let reconciliou = true;
  try {
    let dadosRemotos = dadosSnapshot || null;
    if (!dadosRemotos) {
      const snap = await getDoc(referenciaLida);
      if (referenciaLida !== refEstado || usuarioLido !== usuario || !usuario || !opcoes) return;
      if (!snap.exists()) {
        ultimoRemotoConfirmado = null;
        reconciliadoOk = true; // confirmou que não há cópia remota
        numeroChunksAtuais = 0;
        const localInicial = opcoes.obterEstado();
        if (temDados(localInicial) || (localInicial.config && localInicial.config.apagadoEm)) await gravarRemoto(localInicial);
        else definirStatus('sincronizado', 'Conectado ao Firebase');
        return;
      }
      dadosRemotos = snap.data() || {};
    }

    let local = opcoes.obterEstado();
    numeroChunksAtuais = dadosRemotos.formato === codecRemoto().FORMATO
      ? (parseInt(dadosRemotos.chunks, 10) || 0)
      : 0;

    // Caminho rápido 1 (abertura/retomada com cache local já na mesma revisão exata):
    // evita baixar e analisar todos os chunks quando nada mudou na nuvem.
    if (localCompativelComMetadados(local, dadosRemotos)) {
      reconciliadoOk = true;
      registrarRemotoConfirmado(usuarioLido.uid, dadosRemotos, local, numeroChunksAtuais);
      if (referenciaLida === refEstado) definirStatus('sincronizado', 'Sincronizado com Firebase');
      return;
    }

    // Caminho rápido 2 (mesma revisão já confirmada em memória nesta sessão):
    // reaproveita a cópia remota sem baixar chunks, ainda mesclando edições locais.
    let remoto;
    if (cacheRemotoCompativel(usuarioLido.uid, dadosRemotos)) {
      remoto = {
        state: ultimoRemotoConfirmado.state,
        updatedAt: dadosRemotos.updatedAt,
        clientId: dadosRemotos.clientId || null
      };
    } else {
      remoto = await normalizarRemoto(dadosRemotos, 'current');
      if (referenciaLida !== refEstado || usuarioLido !== usuario || !usuario || !opcoes) return;
      if (remoto && remoto.state) {
        registrarRemotoConfirmado(usuarioLido.uid, dadosRemotos, remoto.state, numeroChunksAtuais);
      } else {
        ultimoRemotoConfirmado = null;
      }
    }
    local = opcoes.obterEstado();
    // Só libera envios depois de confirmar a versão remota (via cache válido ou leitura de todas as partes).
    reconciliadoOk = true;
    if (!remoto) {
      await gravarRemoto(local);
      return;
    }

    // Contas antigas são migradas em silêncio; a transação cria o marcador.
    // O estado atual foi relido após a rede, inclusive após restaurações.
    const canonico = estadoCanonicoParaGravacao(local, remoto);
    const mudouLocal = !window.Store.estadosEquivalentes(canonico, local);
    const mudouRemoto = !window.Store.estadosEquivalentes(canonico, remoto.state);
    if (mudouLocal) aplicarRemoto(canonico, silencioso);
    // A mesma regra canônica resolve exclusão total ANTES das lápides e da
    // mescla, tanto nas leituras quanto nas transações de gravação.
    if ((!geracaoDe(remoto.state) || mudouRemoto) &&
        (temDados(canonico) || temLapides(canonico))) {
      await gravarRemoto(canonico);
    }
    if (referenciaLida === refEstado) definirStatus('sincronizado', 'Sincronizado com Firebase');
  } catch (e) {
    if (referenciaLida !== refEstado) return;
    reconciliou = false;
    console.error('Falha ao sincronizar com Firebase.', e);
    definirStatus('erro', 'Verifique Auth, Firestore e regras');
  } finally {
    reconciliando = false;
    if (referenciaLida !== refEstado) {
      // A nova sessão pode ter solicitado sync enquanto a leitura antiga
      // ainda ocupava a fila. Libera e retoma esse pedido, sem aplicar a resposta antiga.
      const retomar = reconciliarDepois && refEstado && usuario;
      reconciliarDepois = false;
      if (retomar) setTimeout(function () {
        reconciliarComRemoto(true).then(observarMudancas);
      }, 0);
      return;
    }
    if (reconciliou) {
      tentativasReconciliacao = 0;
    } else {
      // Sem retry, uma falha aqui (rede instável, leitura das partes cruzando com
      // a gravação de outro aparelho) deixava a sessão presa nos dados locais até
      // o próximo foco/snapshot — era o "PC mostra dados diferentes do celular".
      // Backoff exponencial 5s → 10s → 20s → ... (teto de 5 min), zerado no sucesso.
      tentativasReconciliacao++;
      const atraso = Math.min(300000, 5000 * Math.pow(2, tentativasReconciliacao - 1));
      clearTimeout(retryReconciliacao);
      retryReconciliacao = setTimeout(function () {
        retryReconciliacao = null;
        if (refEstado) reconciliarComRemoto(true).then(observarMudancas);
      }, atraso);
    }
    if (reconciliarDepois) {
      reconciliarDepois = false;
      setTimeout(function () { reconciliarComRemoto(true); }, 0);
    }
  }
}

function observarMudancas() {
  if (!refEstado || !usuario) return;
  if (cancelarSnapshot) cancelarSnapshot();
  cancelarSnapshot = onSnapshot(refEstado, function (snap) {
    if (!snap.exists() || !opcoes) return;
    if (snap.metadata && snap.metadata.fromCache) return;
    const dados = snap.data() || {};
    if (enviando) {
      if (dados.clientId !== idDispositivo()) snapshotPendenteDuranteEnvio = true;
      return;
    }
    if (dados.clientId === idDispositivo()) return;
    if (usuario && cacheRemotoCompativel(usuario.uid, dados)) return;
    // Já recebemos os metadados do documento principal no snapshot: passamos
    // direto para evitar uma viagem extra (getDoc) antes de buscar os chunks.
    reconciliarComRemoto(true, dados);
  }, function (e) {
    console.error('Snapshot Firebase falhou.', e);
    definirStatus('erro', 'Verifique as regras do Firestore');
  });
}

function iniciar(novasOpcoes) {
  opcoes = novasOpcoes || {};
  // Mantem 'autenticando' ate o onAuthStateChanged confirmar se ha sessao salva,
  // assim quem ja esta logado entra direto sem ver a tela de login piscar.
  definirStatus('autenticando', 'Verificando sua sessão…');
  onAuthStateChanged(auth, function (user) {
    if (envioPendente) { clearTimeout(envioPendente); envioPendente = null; }
    estadoPendenteGravacao = null;
    snapshotPendenteDuranteEnvio = false;
    if (usuario?.uid !== user?.uid) window.GabariteiMateriais?.identificarUsuarioDrive(user?.uid || '');
    usuario = user;
    configuracaoIAPessoal = null;
    reconciliadoOk = false; // nova sessão/usuário: exige nova leitura da nuvem
    ultimoRemotoConfirmado = null;
    numeroChunksAtuais = 0;
    tentativasReconciliacao = 0;
    if (retryReconciliacao) { clearTimeout(retryReconciliacao); retryReconciliacao = null; }
    if (cancelarSnapshot) { cancelarSnapshot(); cancelarSnapshot = null; }
    if (!user) {
      refEstado = null;
      definirStatus('deslogado', 'Entre com Google para sincronizar');
      return;
    }
    refEstado = doc(db, 'users', user.uid, 'state', 'current');
    definirStatus('sincronizando', 'Conectando ao Firebase');
    reconciliarComRemoto(true).then(observarMudancas);
    registrarPush(user); // lembretes de estudo (defensivo; só ativa com VAPID + permissão)
    concluirOAuthOpenRouterSePendente(user);
  });
  registrarReSyncPrimeiroPlano();
}

// O onSnapshot ao vivo morre silenciosamente quando o navegador congela/descarta
// a aba em segundo plano (comum em PWA no celular). Ao voltar ao primeiro plano,
// o app ficava preso nos dados locais antigos e não buscava as novidades da
// nuvem — daí "nenhum estudo registrado hoje" ao abrir no outro aparelho. Aqui
// reconciliamos (busca fresca + reata o ouvinte) a cada foco/volta/reconexão, e
// damos flush no envio pendente ao sair. Espelha o que o sync.js já fazia.
let reSyncRegistrado = false;
function registrarReSyncPrimeiroPlano() {
  if (reSyncRegistrado) return;
  reSyncRegistrado = true;

  let ultimaRetomada = 0;
  function reconciliarFresco(forcar) {
    if (!refEstado || reconciliando || enviando || document.hidden) return;
    const agora = Date.now();
    if (forcar !== true && agora - ultimaRetomada < 8000) return;
    ultimaRetomada = agora;
    reconciliarComRemoto(true).then(observarMudancas);
  }

  window.addEventListener('online', function () { reconciliarFresco(true); });
  window.addEventListener('focus', reconciliarFresco);
  window.addEventListener('pagehide', flushEnvio);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) flushEnvio();
    else reconciliarFresco();
  });
  // Rede de segurança para o onSnapshot que morre em silêncio (aba aberta o dia
  // todo no desktop, sem trocar de janela): a cada 5 min com a aba visível,
  // busca fresca + reata o ouvinte. Ocioso e sem mudanças, custa só uma leitura.
  setInterval(function () {
    if (document.hidden || !refEstado || reconciliando || enviando) return;
    reconciliarFresco();
  }, 5 * 60 * 1000);
}

// Registra o token de push do dispositivo (lembretes de estudo). Tudo aqui é
// defensivo: qualquer falta de suporte/permissão/chave apenas pula, sem quebrar
// o app. O token vai para users/{uid}/push/tokens (doc separado do estado, para
// o sync não sobrescrever).
async function registrarPush(user) {
  try {
    user = user || usuario;
    if (!VAPID_KEY) return;                                   // push não configurado
    if (!user || !('serviceWorker' in navigator)) return;
    const estado = opcoes && opcoes.obterEstado ? opcoes.obterEstado() : null;
    if (!(estado && estado.config && estado.config.lembretesPush === true)) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!(await isMessagingSupported().catch(function () { return false; }))) return;

    // Reutiliza o service worker principal. Registrar outro worker no mesmo escopo
    // raiz substituiria o cache/offline da PWA.
    const reg = await navigator.serviceWorker.ready;
    const messaging = getMessaging(app);
    const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
    if (!token) return;
    tokenPushAtual = token;
    tokenPushUid = user.uid;

    await setDoc(doc(db, 'users', user.uid, 'push', 'tokens'), {
      [token]: {
        criadoEm: new Date().toISOString(),
        ua: (navigator.userAgent || '').slice(0, 200)
      }
    }, { merge: true });
  } catch (e) {
    console.warn('Push não ativado (lembretes):', e && e.message ? e.message : e);
  }
}

function pushConfigurado() {
  return !!VAPID_KEY;
}

async function desativarPushAtual() {
  await removerPushAtual();
}

async function removerPushAtual() {
  const uid = tokenPushUid || (usuario && usuario.uid);
  const token = tokenPushAtual;
  tokenPushAtual = null;
  tokenPushUid = null;
  if (!uid || !token) return;
  try {
    await setDoc(doc(db, 'users', uid, 'push', 'tokens'), {
      [token]: deleteField()
    }, { merge: true });
  } catch (e) {
    console.warn('Não consegui remover o token push do perfil:', e && e.message ? e.message : e);
  }
  try {
    if (await isMessagingSupported().catch(function () { return false; })) {
      await deleteToken(getMessaging(app));
    }
  } catch (e) {
    console.warn('Não consegui remover o token push deste navegador:', e && e.message ? e.message : e);
  }
}

// ---------- Backups diários na nuvem (rotação de 7 dias) ----------
// Um snapshot por dia em users/{uid}/state/backup-<diaDaSemana> (0..6): o slot
// do mesmo dia da semana seguinte sobrescreve o antigo — sempre os últimos ~7
// dias, sem precisar listar/limpar. É a rede de segurança contra corrupção ou
// perda no doc principal. Tudo defensivo: falha (ex.: regra ainda não
// publicada) apenas loga e segue.
const CHAVE_SNAPSHOT_DIA = 'estudos.firebase.snapshotDia';

function chaveSnapshotUsuario(uid) {
  return CHAVE_SNAPSHOT_DIA + '.' + String(uid || '');
}

function informacoesBackupAgora() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_APP, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short'
  }).formatToParts(new Date()).reduce(function (acc, parte) {
    acc[parte.type] = parte.value;
    return acc;
  }, {});
  const diaSemana = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0 };
  return {
    hoje: partes.year + '-' + partes.month + '-' + partes.day,
    slot: 'backup-' + (diaSemana[partes.weekday] == null ? 0 : diaSemana[partes.weekday])
  };
}

function dataBackupNoFuso(iso) {
  const data = new Date(iso);
  if (!Number.isFinite(data.getTime())) return '';
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_APP, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(data).reduce(function (acc, parte) { acc[parte.type] = parte.value; return acc; }, {});
  return partes.year + '-' + partes.month + '-' + partes.day;
}

async function talvezSnapshotDiario(stateLimpo) {
  try {
    if (!usuario || !temDados(stateLimpo)) return;
    const info = informacoesBackupAgora();
    const chaveSnapshot = chaveSnapshotUsuario(usuario.uid);
    if (localStorage.getItem(chaveSnapshot) === info.hoje) return;
    const slotRef = doc(db, 'users', usuario.uid, 'state', info.slot);
    // A decisão de criar o snapshot é global por conta, não por aparelho.
    // Dois dispositivos no mesmo dia não podem sobrescrever o backup entre si.
    await runTransaction(db, async function (tx) {
      const anterior = await tx.get(slotRef);
      const dadosAnteriores = anterior.exists() ? (anterior.data() || {}) : {};
      if (dadosAnteriores.criadoEm && dataBackupNoFuso(dadosAnteriores.criadoEm) === info.hoje) return;
      const codificado = gravarPartesNoLote(tx, info.slot, stateLimpo, dadosAnteriores.chunks);
      tx.set(slotRef, {
        formato: codificado.formato,
        chunks: codificado.partes.length,
        criadoEm: new Date().toISOString(),
        clientId: idDispositivo(),
        rev: revDe(stateLimpo),
        resumo: resumoEstado(stateLimpo),
        savedAt: serverTimestamp()
      });
    });
    localStorage.setItem(chaveSnapshot, info.hoje);
  } catch (e) {
    console.warn('Backup diário na nuvem não gravado:', e && e.message ? e.message : e);
  }
}

function validarSessaoBackup(usuarioInicial) {
  if (!usuario || usuario !== usuarioInicial) {
    throw new Error('A conta mudou durante a consulta do backup. Abra os backups novamente.');
  }
}

// Lista os backups diários existentes (id, data e nº de registros de estudo).
async function listarBackupsNuvem() {
  if (!usuario) throw new Error('Entre para ver os backups na nuvem.');
  const usuarioInicial = usuario;
  const snaps = await Promise.all(Array.from({ length: 7 }, function (_, dia) {
    const id = 'backup-' + dia;
    return getDoc(doc(db, 'users', usuarioInicial.uid, 'state', id)).then(function (snap) {
      return { id, snap };
    });
  }));
  validarSessaoBackup(usuarioInicial);
  const lista = [];
  snaps.forEach(function (item) {
    if (!item.snap.exists()) return;
    const dados = item.snap.data() || {};
    const resumo = dados.resumo || {};
    lista.push({
      id: item.id,
      criadoEm: dados.criadoEm || '',
      registros: Number.isFinite(resumo.registros)
        ? resumo.registros
        : (dados.state ? window.Store.contarRegistros(dados.state) : 0),
      planos: Number.isFinite(resumo.planos)
        ? resumo.planos
        : (dados.state && Array.isArray(dados.state.planos) ? dados.state.planos.length : 0)
    });
  });
  return lista.sort(function (a, b) { return String(b.criadoEm).localeCompare(String(a.criadoEm)); });
}

// Devolve o estado salvo num backup diário (normalizado), para o app mesclar.
async function lerBackupNuvem(id) {
  if (!usuario) throw new Error('Entre para restaurar backups.');
  if (!/^backup-[0-6]$/.test(String(id))) throw new Error('Backup inválido.');
  const usuarioInicial = usuario;
  const snap = await getDoc(doc(db, 'users', usuarioInicial.uid, 'state', String(id)));
  validarSessaoBackup(usuarioInicial);
  if (!snap.exists()) throw new Error('Backup não encontrado.');
  const estado = await lerEstadoDoDocumento(snap.data() || {}, String(id));
  validarSessaoBackup(usuarioInicial);
  if (!estado) throw new Error('Backup não encontrado.');
  return window.Store.normalizar(JSON.parse(JSON.stringify(estado)));
}

function novaGeracaoPrincipal() {
  return 'principal-' + Date.now().toString(36) + '-' + idDispositivo().slice(-12) +
    '-' + Math.random().toString(36).slice(2, 7);
}

// Inicialização explícita da conta: o usuário escolhe o aparelho que contém a
// cópia correta. A transação guarda a versão remota anterior no backup do dia e
// só então substitui o estado principal por uma nova geração oficial.
async function definirComoPrincipal() {
  if (!usuario || !refEstado || !opcoes || !opcoes.obterEstado) {
    throw new Error('Entre com Google antes de definir a versão principal.');
  }
  if (envioPendente) {
    clearTimeout(envioPendente);
    envioPendente = null;
  }
  if (promessaGravacao) await promessaGravacao;
  const escolhido = prepararEstadoRemoto(opcoes.obterEstado());
  if (!temDados(escolhido)) {
    throw new Error('Este aparelho não possui dados de estudo para tornar principais.');
  }

  const geracao = novaGeracaoPrincipal();
  const criadoEm = new Date().toISOString();
  const infoBackup = informacoesBackupAgora();
  definirStatus('sincronizando', 'Criando versão principal e backup de segurança');

  try {
    const resultado = await runTransaction(db, async function (transacao) {
      const slotRef = doc(db, 'users', usuario.uid, 'state', infoBackup.slot);
      const leituras = await Promise.all([
        transacao.get(refEstado),
        transacao.get(slotRef)
      ]);
      const snapAtual = leituras[0];
      const snapBackup = leituras[1];
      const dadosAtuais = snapAtual.exists() ? (snapAtual.data() || {}) : null;
      const dadosBackup = snapBackup.exists() ? (snapBackup.data() || {}) : {};
      const chunksAtuais = dadosAtuais && dadosAtuais.formato === codecRemoto().FORMATO
        ? (parseInt(dadosAtuais.chunks, 10) || 0)
        : 0;
      const remotoAnterior = dadosAtuais
        ? await normalizarRemoto(dadosAtuais, 'current', function (referencia) {
          return transacao.get(referencia);
        })
        : null;

      if (remotoAnterior && remotoAnterior.state) {
        const anteriorLimpo = prepararEstadoRemoto(remotoAnterior.state);
        const backupCodificado = gravarPartesNoLote(
          transacao,
          infoBackup.slot,
          anteriorLimpo,
          dadosBackup.chunks
        );
        transacao.set(slotRef, {
          formato: backupCodificado.formato,
          chunks: backupCodificado.partes.length,
          criadoEm,
          clientId: idDispositivo(),
          rev: revDe(anteriorLimpo),
          resumo: resumoEstado(anteriorLimpo),
          savedAt: serverTimestamp()
        });
      }

      const principal = window.Store.normalizar(JSON.parse(JSON.stringify(escolhido)));
      principal.config.syncGeneration = geracao;
      principal.config.syncGenerationCreatedAt = criadoEm;
      principal.config.rev = Math.max(revDe(principal), revDe(remotoAnterior && remotoAnterior.state)) + 1;
      principal.config.atualizadoEm = criadoEm;
      if (temDados(principal)) delete principal.config.apagadoEm;
      const principalLimpo = prepararEstadoRemoto(principal);
      const codificado = gravarPartesNoLote(transacao, 'current', principalLimpo, chunksAtuais);
      transacao.set(refEstado, {
        formato: codificado.formato,
        chunks: codificado.partes.length,
        updatedAt: criadoEm,
        clientId: idDispositivo(),
        syncGeneration: geracao,
        rev: revDe(principalLimpo),
        resumo: resumoEstado(principalLimpo),
        savedAt: serverTimestamp()
      });
      return {
        state: principalLimpo,
        chunks: codificado.partes.length,
        backupId: remotoAnterior && remotoAnterior.state ? infoBackup.slot : null
      };
    }, { maxAttempts: 5 });

    estadoPendenteGravacao = null;
    numeroChunksAtuais = resultado.chunks;
    reconciliadoOk = true;
    registrarRemotoConfirmado(
      usuario.uid,
      { updatedAt: criadoEm, clientId: idDispositivo() },
      resultado.state,
      resultado.chunks
    );
    if (resultado.backupId) {
      localStorage.setItem(chaveSnapshotUsuario(usuario.uid), infoBackup.hoje);
    }
    aplicarRemoto(resultado.state, true);
    definirStatus('sincronizado', 'Este aparelho definiu a versão principal');
    return {
      geracao,
      criadoEm,
      backupId: resultado.backupId,
      resumo: resumoEstado(resultado.state)
    };
  } catch (e) {
    definirStatus('erro', e && e.message ? e.message : 'Falha ao criar a versão principal');
    throw e;
  }
}

// Ação manual para um aparelho secundário: ignora seu cache local e baixa a
// geração oficial exatamente como está na nuvem. A UI baixa um JSON local antes.
async function baixarVersaoPrincipal() {
  if (!usuario || !refEstado) throw new Error('Entre com Google para baixar a versão principal.');
  if (envioPendente) {
    clearTimeout(envioPendente);
    envioPendente = null;
  }
  estadoPendenteGravacao = null;
  if (promessaGravacao) await promessaGravacao;
  definirStatus('sincronizando', 'Baixando versão principal do Firebase');
  try {
    const snap = await getDoc(refEstado);
    if (!snap.exists()) throw new Error('Ainda não existe uma versão principal na nuvem.');
    const dados = snap.data() || {};
    const remoto = await normalizarRemoto(dados, 'current');
    if (!remoto || !geracaoDe(remoto.state)) {
      throw new Error('A versão principal ainda não foi definida no PC com os dados corretos.');
    }
    numeroChunksAtuais = dados.formato === codecRemoto().FORMATO
      ? (parseInt(dados.chunks, 10) || 0)
      : 0;
    reconciliadoOk = true;
    registrarRemotoConfirmado(usuario.uid, dados, remoto.state, numeroChunksAtuais);
    aplicarRemoto(remoto.state, true);
    definirStatus('sincronizado', 'Versão principal baixada do Firebase');
    return {
      geracao: geracaoDe(remoto.state),
      criadoEm: remoto.state.config && remoto.state.config.syncGenerationCreatedAt,
      resumo: resumoEstado(remoto.state)
    };
  } catch (e) {
    definirStatus('erro', e && e.message ? e.message : 'Falha ao baixar a versão principal');
    throw e;
  }
}

function agendarEnvio(state) {
  if (!usuario || !refEstado) return;
  clearTimeout(envioPendente);
  envioPendente = null;
  envioPendente = setTimeout(function () {
    envioPendente = null;
    // Ainda não leu a nuvem nesta sessão (reconciliação falhou/pendente):
    // reconcilia em vez de gravar direto — a mescla decide e envia o resultado.
    if (!reconciliadoOk) { reconciliarComRemoto(true); return; }
    gravarRemoto(opcoes && opcoes.obterEstado ? opcoes.obterEstado() : state).catch(function () {});
  }, DEBOUNCE_ENVIO_MS);
  definirStatus('pendente', 'Salvo neste aparelho · sincronização agendada');
}

// Antecipa, em melhor esforço, o último envio agendado antes de a aba ser
// congelada/fechada. O dado já está seguro no localStorage; se o navegador não
// der tempo ao Firestore, ele será reconciliado na próxima abertura.
function flushEnvio() {
  if (!envioPendente) return;
  clearTimeout(envioPendente);
  envioPendente = null;
  if (!reconciliadoOk) return; // nunca sobrescrever a nuvem sem tê-la lido antes
  if (opcoes && opcoes.obterEstado) gravarRemoto(opcoes.obterEstado()).catch(function () {});
}

function sincronizarAgora(opcoesSync) {
  return reconciliarComRemoto(!(opcoesSync && opcoesSync.silencioso === false));
}

async function conectarDrivePosLogin(uid, token) {
  const M = window.GabariteiMateriais;
  if (!uid || !token || !M || typeof M.criarClienteDrive !== 'function') return false;
  try {
    const cliente = M.criarClienteDrive(token);
    const pastaId = await cliente.garantirPasta();
    if (auth.currentUser?.uid !== uid) return false;
    M.identificarUsuarioDrive(uid);
    M.definirSessaoDrive(token, pastaId);
    return true;
  } catch (_) {
    // Se o usuário desmarcou o acesso ao Drive no consentimento do Google ou está sem rede,
    // o login principal continua normalmente e o Drive segue opcional.
    return false;
  }
}

async function login() {
  definirStatus('entrando', 'Abrindo login do Google');
  const resultado = await signInWithPopup(auth, provider);
  const uid = resultado?.user?.uid || auth.currentUser?.uid || '';
  const token = GoogleAuthProvider.credentialFromResult(resultado)?.accessToken || '';
  if (uid && token) {
    conectarDrivePosLogin(uid, token);
  }
  return resultado;
}

async function autorizarNotebookGoogle() {
  const conta = auth.currentUser;
  if (!conta) throw new Error('Entre no Gabaritei com sua conta Google pessoal primeiro.');
  const permissao = new GoogleAuthProvider();
  permissao.addScope('https://www.googleapis.com/auth/notebook');
  permissao.setCustomParameters({ login_hint: conta.email || '' });
  try {
    const resultado = await reauthenticateWithPopup(conta, permissao);
    const token = GoogleAuthProvider.credentialFromResult(resultado)?.accessToken;
    if (!token || auth.currentUser?.uid !== conta.uid) throw new Error();
    return token;
  } catch (erro) {
    if (erro.code === 'auth/popup-closed-by-user') throw new Error('A conexão foi cancelada.');
    if (erro.code === 'auth/popup-blocked') throw new Error('Autorize a janela de login do Google no navegador e tente novamente.');
    if (erro.code === 'auth/user-mismatch') throw new Error('Selecione a mesma conta Google que está no Gabaritei.');
    throw new Error('O Google não autorizou a conexão. Confira a conta pessoal e as permissões do aplicativo.');
  }
}

async function autorizarDriveGoogle() {
  const conta = auth.currentUser;
  if (!conta) throw new Error('Entre no Gabaritei com sua conta Google pessoal primeiro.');
  const permissao = new GoogleAuthProvider();
  permissao.addScope('https://www.googleapis.com/auth/drive.file');
  permissao.setCustomParameters({ login_hint: conta.email || '' });
  try {
    const resultado = await reauthenticateWithPopup(conta, permissao);
    const token = GoogleAuthProvider.credentialFromResult(resultado)?.accessToken;
    if (!token || auth.currentUser?.uid !== conta.uid) throw new Error();
    return token;
  } catch (erro) {
    if (erro.code === 'auth/popup-closed-by-user') throw new Error('A conexão com o Google Drive foi cancelada.');
    if (erro.code === 'auth/popup-blocked') throw new Error('Autorize a janela de login do Google no navegador e tente novamente.');
    if (erro.code === 'auth/user-mismatch') throw new Error('Selecione a mesma conta Google que está no Gabaritei.');
    throw new Error('O Google não autorizou o acesso ao Google Drive. Tente novamente.');
  }
}

const PERFIS_NOTEBOOKLM = new Set([
  'RAsqVsn3LKfinbm2OJzJzYdvny23',
  '8xdrkUV7W8WOy3NeRXM79mjnBnZ2'
]);

const PERFIS_OPENBOT_REDACOES = Object.freeze({
  RAsqVsn3LKfinbm2OJzJzYdvny23: 'casar70@gmail.com',
  RbbSCeB4xoYyGVOwZocyr3N9S2R2: 'fafa.medeiros1702@gmail.com'
});

function podeTestarNotebookLM(user) {
  return user?.emailVerified === true && PERFIS_NOTEBOOKLM.has(user.uid);
}

function podeUsarOpenBotRedacoes(user) {
  if (!user || user.emailVerified !== true) return false;
  const emailAutorizado = PERFIS_OPENBOT_REDACOES[user.uid];
  return !!emailAutorizado && String(user.email || '').trim().toLowerCase() === emailAutorizado;
}

async function logout(opcoesLogout) {
  opcoesLogout = opcoesLogout || {};
  if (opcoesLogout.sincronizarAntes !== false && usuario) {
    if (!reconciliadoOk) await reconciliarComRemoto(true);
    if (!reconciliadoOk || statusAtual.estado === 'erro') {
      throw new Error('Não foi possível confirmar a sincronização. Conecte-se à internet antes de sair.');
    }
    if (envioPendente) {
      clearTimeout(envioPendente);
      envioPendente = null;
    }
    ultimoErroGravacao = null;
    if (opcoes && opcoes.obterEstado) await gravarRemoto(opcoes.obterEstado());
    if (ultimoErroGravacao) {
      throw new Error('Não foi possível salvar as alterações antes de sair. Tente novamente.');
    }
  }
  await removerPushAtual();
  if (usuario) localStorage.removeItem(chaveSnapshotUsuario(usuario.uid));
  // A aplicação limpa estado e timer neste ponto: depois da última gravação
  // confirmada, mas antes de o Auth anunciar a sessão como deslogada.
  if (typeof opcoesLogout.antesDeSair === 'function') {
    await opcoesLogout.antesDeSair();
  }
  await signOut(auth);
  return { sincronizado: true };
}

function status() { return statusAtual; }
function ativo() { return !!usuario; }
function temEnvioPendente() { return !!(envioPendente || estadoPendenteGravacao || enviando || reconciliando); }

async function carregarCatalogoGlobal() {
  const snap = await getDoc(refCatalogo);
  if (!snap.exists()) return [];
  const dados = snap.data();
  return Array.isArray(dados.editais) ? dados.editais : [];
}

function observarCatalogoGlobal(receber, falhar) {
  return onSnapshot(refCatalogo, snap => {
    const dados = snap.exists() ? snap.data() : {};
    receber(Array.isArray(dados.editais) ? dados.editais : []);
  }, falhar);
}

async function publicarCatalogoGlobal(editais) {
  if (!usuario || String(usuario.email || '').toLowerCase() !== 'casar70@gmail.com') {
    throw new Error('Apenas o administrador pode publicar o catálogo global.');
  }
  const catalogo = {
    editais: Array.isArray(editais) ? editais : [],
    atualizadoEm: new Date().toISOString(),
    atualizadoPor: usuario.email
  };
  validarTamanhoRemoto(catalogo, 'O catálogo');
  await setDoc(refCatalogo, Object.assign(catalogo, {
    savedAt: serverTimestamp()
  }), { merge: true });
}

async function enviarPedidoEdital(pedido) {
  if (!usuario) throw new Error('Entre para pedir um edital.');
  const texto = String((pedido && pedido.texto) || '').trim();
  if (!texto) throw new Error('Descreva o edital desejado.');
  if (texto.length > 500) throw new Error('O pedido deve ter no máximo 500 caracteres.');
  await setDoc(doc(db, 'pedidosEdital', usuario.uid), {
    texto,
    status: 'novo',
    criadoEm: new Date().toISOString(),
    usuario: {
      uid: usuario.uid,
      email: usuario.email || '',
      nome: usuario.displayName || ''
    },
    savedAt: serverTimestamp()
  });
}

async function carregarPedidosEdital() {
  if (!usuario || String(usuario.email || '').toLowerCase() !== 'casar70@gmail.com') {
    throw new Error('Apenas o administrador pode ler pedidos.');
  }
  const snap = await getDocs(pedidosCollection);
  const pedidos = [];
  snap.forEach(function (d) {
    const dados = d.data() || {};
    if (dados.status !== 'atendido') pedidos.push(Object.assign({ id: d.id }, dados));
  });
  return pedidos.sort(function (a, b) { return String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')); });
}

async function marcarPedidoAtendido(id) {
  if (!usuario || String(usuario.email || '').toLowerCase() !== 'casar70@gmail.com') {
    throw new Error('Apenas o administrador pode atualizar pedidos.');
  }
  await updateDoc(doc(db, 'pedidosEdital', id), { status: 'atendido', atendidoEm: new Date().toISOString() });
}

// Gera flashcards via Cloud Function (a chave do Gemini fica no servidor).
// Exige usuário autenticado; devolve { cards: [{frente, verso}], modelo }.
async function gerarFlashcardsIA(payload) {
  if (!usuario) throw new Error('Faça login para gerar flashcards com IA.');
  const fn = httpsCallable(functions, 'gerarFlashcards');
  const res = await fn({
    material: (payload && payload.material) || '',
    disciplina: (payload && payload.disciplina) || '',
    quantidade: (payload && payload.quantidade) || 10
  });
  return res.data;
}

function usuarioQuestoesIA(){
  if(!usuario)throw new Error('Entre na sua conta para usar questões com IA.');
  return usuario;
}
const IA_PROVIDER_MODULE = './questoes-ia-provider.js?v=20261214-ia-um-clique';
function modelosGroqConfig(){
  const cfg=window.GabariteiIAConfig||{};
  return Array.isArray(cfg.groqModels)&&cfg.groqModels.length?cfg.groqModels:[cfg.groqModel].filter(Boolean);
}
function modelosOpenRouterConfig(){
  const cfg=window.GabariteiIAConfig||{};
  return Array.isArray(cfg.openrouterModels)&&cfg.openrouterModels.length?cfg.openrouterModels:[cfg.openrouterModel].filter(Boolean);
}
function openRouterSuporta(modelo,modo){
  const cfg=window.GabariteiIAConfig||{};
  if(modo==='pdf')return Array.isArray(cfg.openrouterPdfModels)&&cfg.openrouterPdfModels.includes(modelo);
  if(modo==='imagem')return Array.isArray(cfg.openrouterVisionModels)&&cfg.openrouterVisionModels.includes(modelo);
  return true;
}
async function carregarCredenciaisIA(user){
  if(configuracaoIAPessoal&&configuracaoIAPessoal.uid===user.uid)return configuracaoIAPessoal;
  const [personalSnap,legacySnap,groqSnap,orSnap,prefSnap]=await Promise.all([
    getDoc(doc(db,'users',user.uid,'privateSettings','aiPersonal')),
    getDoc(doc(db,'users',user.uid,'privateSettings','ai')),
    getDoc(doc(db,'users',user.uid,'privateSettings','groq')),
    getDoc(doc(db,'users',user.uid,'privateSettings','openrouter')),
    getDoc(doc(db,'users',user.uid,'privateSettings','aiPreference')).catch(()=>null)
  ]);
  if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
  const gemRaw=personalSnap.exists()?personalSnap.data():(legacySnap.exists()?legacySnap.data():null);
  const gemini=(gemRaw&&gemRaw.freeOnly===true&&typeof gemRaw.apiKey==='string')?{uid:user.uid,provider:'gemini',apiKey:gemRaw.apiKey,model:gemRaw.model,freeOnly:true,legado:!personalSnap.exists()}:null;
  const groqRaw=groqSnap.exists()?groqSnap.data():null;
  const groq=(groqRaw&&groqRaw.freeOnly===true&&typeof groqRaw.apiKey==='string')?{uid:user.uid,provider:'groq',apiKey:groqRaw.apiKey,model:groqRaw.model,freeOnly:true}:null;
  const orRaw=orSnap.exists()?orSnap.data():null;
  const openrouter=(orRaw&&orRaw.freeOnly===true&&typeof orRaw.apiKey==='string')?{uid:user.uid,provider:'openrouter',apiKey:orRaw.apiKey,model:orRaw.model,freeOnly:true}:null;
  const prefRaw=prefSnap&&prefSnap.exists()?prefSnap.data():null;
  const preferencia=(prefRaw&&['gemini','groq','openrouter'].includes(prefRaw.provider))?prefRaw.provider:'';
  configuracaoIAPessoal={uid:user.uid,preferencia,creds:{gemini,groq,openrouter}};
  return configuracaoIAPessoal;
}
function escolherCredencialIA(bundle,modo){
  const {creds,preferencia}=bundle;
  const tipo=modo===true?'pdf':(modo||'texto');
  const suporta=(p)=>{
    const c=creds[p];
    if(!c)return false;
    if(tipo==='texto')return true;
    if(p==='gemini')return true;
    if(p==='openrouter')return openRouterSuporta(c.model,tipo);
    return false;
  };
  const ordemBase=tipo==='texto'?['groq','openrouter','gemini']:['gemini','openrouter'];
  const ordem=preferencia?[preferencia,...ordemBase.filter(p=>p!==preferencia)]:ordemBase;
  for(const p of ordem){if(suporta(p))return creds[p];}
  if(tipo==='pdf')throw new Error('Para ler PDF direto, conecte sua chave Gemini ou escolha o modelo Meta Muse Ember 1.1 (:free) no OpenRouter em IA.');
  if(tipo==='imagem')throw new Error('Para transcrever fotos, conecte sua chave Gemini ou escolha um modelo com visão no OpenRouter (Gemma 4 31B, Nemotron Super VL ou Muse Ember).');
  throw new Error('Conecte uma chave gratuita (Gemini, Groq ou OpenRouter) em Ajustar minha IA.');
}
async function obterConfiguracaoIAPessoal(user,modo=false){
  const bundle=await carregarCredenciaisIA(user);
  return escolherCredencialIA(bundle,modo);
}
async function statusIAPessoal(){
  const user=usuarioQuestoesIA();
  try{
    const bundle=await carregarCredenciaisIA(user);
    const {creds}=bundle;
    let ativa=null;
    try{ativa=escolherCredencialIA(bundle,'texto');}catch(_){}
    let foto=null;
    try{foto=escolherCredencialIA(bundle,'imagem');}catch(_){}
    let pdf=null;
    try{pdf=escolherCredencialIA(bundle,'pdf');}catch(_){}
    return {
      configurado:!!ativa,
      provedor:ativa?ativa.provider:'',
      modelo:ativa?ativa.model:'',
      suporteFoto:foto?{provedor:foto.provider,modelo:foto.model}:null,
      suportePdf:pdf?{provedor:pdf.provider,modelo:pdf.model}:null,
      ativos:{
        gemini:creds.gemini?{configurado:true,modelo:creds.gemini.model,legado:!!creds.gemini.legado}:{configurado:false,modelo:''},
        groq:creds.groq?{configurado:true,modelo:creds.groq.model}:{configurado:false,modelo:''},
        openrouter:creds.openrouter?{configurado:true,modelo:creds.openrouter.model}:{configurado:false,modelo:''}
      }
    };
  }catch(_){
    return {configurado:false,provedor:'',modelo:'',suporteFoto:null,suportePdf:null,ativos:{gemini:{configurado:false,modelo:''},groq:{configurado:false,modelo:''},openrouter:{configurado:false,modelo:''}}};
  }
}
async function definirPreferenciaIA(user,provider){
  await setDoc(doc(db,'users',user.uid,'privateSettings','aiPreference'),{provider});
}
async function configurarIAPessoal(apiKey,model){
  const user=usuarioQuestoesIA();apiKey=String(apiKey||'').trim();
  if(!/^AIza[\w-]{25,160}$/.test(apiKey))throw Error('Cole uma chave válida do Google AI Studio.');
  if(!(window.GabariteiIAConfig.personalModels||[window.GabariteiIAConfig.model]).includes(model))throw Error('Escolha um dos modelos disponíveis.');
  const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model),{headers:{'x-goog-api-key':apiKey}});
  if(!response.ok)throw Error('Não foi possível validar a chave e o acesso ao modelo. Confira a chave e as restrições do projeto.');
  if(usuario!==user)throw Error('A conta mudou. Reabra a configuração.');
  await setDoc(doc(db,'users',user.uid,'privateSettings','aiPersonal'),{apiKey,model,freeOnly:true});
  await definirPreferenciaIA(user,'gemini').catch(()=>{});
  if(usuario!==user)throw Error('A conta mudou. Reabra a configuração.');
  configuracaoIAPessoal=null;return {configurado:true,provedor:'gemini',modelo:model};
}
async function desativarGemini(){
  const user=usuarioQuestoesIA();
  await deleteDoc(doc(db,'users',user.uid,'privateSettings','aiPersonal'));
  if(usuario!==user)throw Error('A conta mudou.');
  configuracaoIAPessoal=null;
  return statusIAPessoal();
}
async function configurarGroq(apiKey,model){
  const user=usuarioQuestoesIA();apiKey=String(apiKey||'').trim();
  const permitidos=modelosGroqConfig();
  model=model||window.GabariteiIAConfig.groqModel||permitidos[0];
  if(!/^gsk_[A-Za-z0-9_-]{20,200}$/.test(apiKey))throw Error('Cole uma chave válida do console Groq.');
  if(!permitidos.includes(model))throw Error('Escolha um dos modelos gratuitos disponíveis no Groq.');
  const response=await fetch('https://api.groq.com/openai/v1/models',{headers:{Authorization:'Bearer '+apiKey}});
  if(!response.ok)throw Error('Não foi possível validar sua chave Groq.');
  const result=await response.json();
  if(!result.data?.some(m=>m.id===model))throw Error('O modelo escolhido não está disponível nesta conta Groq.');
  if(usuario!==user)throw Error('A conta mudou.');
  await setDoc(doc(db,'users',user.uid,'privateSettings','groq'),{apiKey,model,freeOnly:true});
  await definirPreferenciaIA(user,'groq').catch(()=>{});
  if(usuario!==user)throw Error('A conta mudou.');
  configuracaoIAPessoal=null;
  return {configurado:true,provedor:'groq',modelo:model};
}
async function desativarGroq(){
  const user=usuarioQuestoesIA();
  await deleteDoc(doc(db,'users',user.uid,'privateSettings','groq'));
  if(usuario!==user)throw Error('A conta mudou.');
  configuracaoIAPessoal=null;
  return statusIAPessoal();
}
async function configurarOpenRouter(apiKey,model){
  const user=usuarioQuestoesIA();apiKey=String(apiKey||'').trim();
  const permitidos=modelosOpenRouterConfig();
  model=model||window.GabariteiIAConfig.openrouterModel||permitidos[0];
  if(!/^sk-or-v1-[A-Za-z0-9_-]{20,200}$/.test(apiKey))throw Error('Cole uma chave válida do OpenRouter (começa com sk-or-v1-).');
  if(!model.endsWith(':free')||!permitidos.includes(model))throw Error('Escolha um dos modelos gratuitos (:free) disponíveis no OpenRouter.');
  const response=await fetch('https://openrouter.ai/api/v1/key',{headers:{Authorization:'Bearer '+apiKey}});
  if(!response.ok)throw Error('Não foi possível validar sua chave do OpenRouter. Confira se ela está ativa.');
  if(usuario!==user)throw Error('A conta mudou.');
  await setDoc(doc(db,'users',user.uid,'privateSettings','openrouter'),{apiKey,model,freeOnly:true});
  await definirPreferenciaIA(user,'openrouter').catch(()=>{});
  if(usuario!==user)throw Error('A conta mudou.');
  configuracaoIAPessoal=null;
  return {configurado:true,provedor:'openrouter',modelo:model};
}
async function desativarOpenRouter(){
  const user=usuarioQuestoesIA();
  await deleteDoc(doc(db,'users',user.uid,'privateSettings','openrouter'));
  if(usuario!==user)throw Error('A conta mudou.');
  configuracaoIAPessoal=null;
  return statusIAPessoal();
}
const CHAVE_PKCE_OPENROUTER = 'gabaritei.openrouter.pkce';
let oauthOpenRouterPendente = null;
function lerPkceSalvo(){
  for(const st of [sessionStorage,localStorage]){
    try{
      const raw=st.getItem(CHAVE_PKCE_OPENROUTER);
      if(!raw)continue;
      const obj=JSON.parse(raw);
      if(obj&&typeof obj.codeVerifier==='string'&&(Date.now()-(Number(obj.criadoEm)||0))<15*60*1000)return obj;
    }catch(_){}
  }
  return null;
}
function limparPkceSalvo(){
  try{sessionStorage.removeItem(CHAVE_PKCE_OPENROUTER);}catch(_){}
  try{localStorage.removeItem(CHAVE_PKCE_OPENROUTER);}catch(_){}
}
(function capturarRetornoOAuthOpenRouter(){
  try{
    if(typeof location==='undefined'||!location.search)return;
    const params=new URLSearchParams(location.search);
    const code=params.get('code');
    if(!code)return;
    const salvo=lerPkceSalvo();
    if(!salvo)return;
    oauthOpenRouterPendente={code,codeVerifier:salvo.codeVerifier,modelo:salvo.modelo||''};
    limparPkceSalvo();
    const destinoHash=salvo.origemHash&&salvo.origemHash.startsWith('#')?salvo.origemHash:(location.hash||'#cadernos');
    params.delete('code');
    const qs=params.toString();
    history.replaceState(null,'',location.pathname+(qs?'?'+qs:'')+destinoHash);
  }catch(_){}
})();
async function iniciarOAuthOpenRouter(origemHash,model){
  usuarioQuestoesIA();
  const cfg=window.GabariteiIAConfig||{};
  const permitidos=modelosOpenRouterConfig();
  const escolhido=(model&&permitidos.includes(model))?model:(cfg.openrouterModel||permitidos[0]);
  const provider=await import(IA_PROVIDER_MODULE);
  const {codeVerifier,codeChallenge}=await provider.gerarPkceOpenRouter();
  const payload=JSON.stringify({codeVerifier,origemHash:origemHash||location.hash||'#cadernos',modelo:escolhido,criadoEm:Date.now()});
  try{sessionStorage.setItem(CHAVE_PKCE_OPENROUTER,payload);}catch(_){}
  try{localStorage.setItem(CHAVE_PKCE_OPENROUTER,payload);}catch(_){}
  const callbackUrl=location.origin+location.pathname;
  const authUrl=provider.montarUrlOAuthOpenRouter(callbackUrl,codeChallenge);
  location.assign(authUrl);
}
async function concluirOAuthOpenRouterSePendente(user){
  if(!oauthOpenRouterPendente||!user)return;
  const pendencia=oauthOpenRouterPendente;
  oauthOpenRouterPendente=null;
  try{
    const provider=await import(IA_PROVIDER_MODULE);
    const apiKey=await provider.trocarCodigoOAuthOpenRouter(pendencia.code,pendencia.codeVerifier);
    if(usuario!==user)throw Error('A conta mudou durante a autorização.');
    const saved=await configurarOpenRouter(apiKey,pendencia.modelo||window.GabariteiIAConfig?.openrouterModel);
    window.dispatchEvent(new CustomEvent('gabaritei-ia-conectada',{detail:{ok:true,provedor:'openrouter',modelo:saved.modelo}}));
  }catch(err){
    window.dispatchEvent(new CustomEvent('gabaritei-ia-conectada',{detail:{ok:false,erro:String(err&&err.message||'Não foi possível concluir a conexão com o OpenRouter.')}}));
  }
}
async function selecionarProvedorIA(provedor,model){
  const user=usuarioQuestoesIA();
  if(!['gemini','groq','openrouter'].includes(provedor))throw Error('Provedor de IA inválido.');
  const bundle=await carregarCredenciaisIA(user);
  const atual=bundle.creds[provedor];
  if(!atual)throw Error('Conecte a chave deste provedor antes de ativá-lo.');
  if(model&&model!==atual.model){
    if(provedor==='gemini'){
      if(atual.legado)throw Error('Para trocar o modelo do Gemini, cole sua chave pessoal abaixo.');
      await configurarIAPessoal(atual.apiKey,model);
      return statusIAPessoal();
    }
    if(provedor==='groq'){
      await configurarGroq(atual.apiKey,model);
      return statusIAPessoal();
    }
    if(provedor==='openrouter'){
      await configurarOpenRouter(atual.apiKey,model);
      return statusIAPessoal();
    }
  }
  await definirPreferenciaIA(user,provedor);
  if(usuario!==user)throw Error('A conta mudou.');
  configuracaoIAPessoal=null;
  return statusIAPessoal();
}
async function gerarQuestoesIA(config,parts,onStatus,origem){
  const user=usuarioQuestoesIA();
  if(parts.length!==1||!parts[0]||(!parts[0].text&&!parts[0].inlineData))throw new Error('Envie um material antes de gerar.');
  const mediaPart=parts.find(p=>p&&p.inlineData);
  const modo=mediaPart?(mediaPart.inlineData.mimeType==='application/pdf'?'pdf':'imagem'):false;
  const credential=await obterConfiguracaoIAPessoal(user,modo);
  const tamanhoLote=credential.provider==='groq'?3:(credential.provider==='openrouter'?5:10);
  const limiteMs=(credential.provider==='groq'||credential.provider==='openrouter')?150000:90000;
  return window.QuestoesIA.gerarEmLotes(config,async(chunk,contexto)=>{
    if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
    const controller=new AbortController();let timeout;
    const tarefa=(async()=>{
      const [provider]=await Promise.all([import(IA_PROVIDER_MODULE),Promise.resolve(credential)]);
      if(controller.signal.aborted)throw new Error('timeout: conexão com a IA demorou.');
      if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
      const informar=(msg)=>{if(onStatus)onStatus(msg||('Gerando '+(contexto.geradas+1)+'–'+(contexto.geradas+chunk.quantidade)+' de '+contexto.solicitadas+' questões · etapa '+contexto.indice+' de '+contexto.total+'…'));};informar();
      const response=await provider.gerar(chunk,parts,controller.signal,informar,credential,contexto);
      if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');return response;
    })();
    try{return await Promise.race([tarefa,new Promise((_,reject)=>{timeout=setTimeout(()=>{controller.abort();reject(new Error('timeout: a conexão com a IA demorou. Tente novamente.'));},limiteMs);})]);}
    finally{clearTimeout(timeout);}
  },origem,tamanhoLote,true);
}
async function listarCadernosIA(){
  const user=usuarioQuestoesIA();
  const snap=await getDocs(query(collection(db,'users',user.uid,'questionSets'),orderBy('atualizadoEm','desc'),limit(50)));
  if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
  const lista=[];
  for(const item of snap.docs){let raw;try{raw=JSON.parse(item.data().conteudo);}catch(_){continue;}if(raw.excluidoEm){await deleteDoc(item.ref);continue;}raw.id=item.id;try{lista.push(window.QuestoesIA.caderno(raw));}catch(_){console.warn('Caderno inválido ignorado.');}}
  return lista;
}
async function excluirCadernoIA(id){
  const user=usuarioQuestoesIA();if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id))throw Error('Identificador de caderno inválido.');
  await deleteDoc(doc(db,'users',user.uid,'questionSets',id));
  if(usuario!==user)throw Error('A conta mudou. Reabra seus cadernos.');
}
async function salvarCadernoIA(banco){
  const user=usuarioQuestoesIA();
  if(!banco.id)banco.id=crypto.randomUUID();
  const now=new Date().toISOString();
  const clean=window.QuestoesIA.caderno({...banco,criadoEm:banco.criadoEm||now,atualizadoEm:now});
  await setDoc(doc(db,'users',user.uid,'questionSets',clean.id),{nome:clean.nome,quantidade:clean.questoes.length,conteudo:JSON.stringify(clean),criadoEm:clean.criadoEm,atualizadoEm:now,arquivadoEm:clean.arquivadoEm});
  if(usuario!==user)throw new Error('A conta mudou. O caderno foi salvo na conta anterior.');
  return clean;
}

async function explicarAlternativas(questao,onStatus){
  const user=usuarioQuestoesIA(),prompt=window.QuestoesIA.promptExplicacoes(questao);
  const controller=new AbortController();let timeout;
  const tarefa=(async()=>{
    const [provider,credential]=await Promise.all([import(IA_PROVIDER_MODULE),obterConfiguracaoIAPessoal(user)]);
    if(controller.signal.aborted)throw Error('timeout: a explicação demorou. Tente novamente.');
    if(usuario!==user)throw Error('A conta mudou. Abra o caderno novamente.');
    const response=await provider.solicitar(prompt,[],controller.signal,onStatus,credential,3500,window.QuestoesIA.explicacoesSchema);
    if(usuario!==user)throw Error('A conta mudou. Abra o caderno novamente.');
    return window.QuestoesIA.validarExplicacoes(response,questao);
  })();
  try{return await Promise.race([tarefa,new Promise((_,reject)=>{timeout=setTimeout(()=>{controller.abort();reject(Error('timeout: a explicação demorou. Tente novamente.'));},150000);})]);}finally{clearTimeout(timeout);}
}
async function corrigirRedacao(input,onStatus){
  const user=usuarioQuestoesIA(),clean=window.Redacoes.preparar(input,true);
  const controller=new AbortController();let timeout;
  const tarefa=(async()=>{
    const [provider,credential]=await Promise.all([import(IA_PROVIDER_MODULE),obterConfiguracaoIAPessoal(user)]);
    if(controller.signal.aborted)throw new Error('timeout: conexão com a IA demorou.');
    if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
    const response=await provider.solicitar(window.Redacoes.prompt(clean),[],controller.signal,onStatus,credential,12000,window.Redacoes.avaliacaoSchema);
    if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
    return window.Redacoes.validarAvaliacao(response,clean);
  })();
  try{return await Promise.race([tarefa,new Promise((_,reject)=>{timeout=setTimeout(()=>{controller.abort();reject(new Error('timeout: a conexão com a IA demorou. Tente novamente.'));},150000);})]);}
  finally{clearTimeout(timeout);}
}
async function transcreverRedacao(part,onStatus){
  const user=usuarioQuestoesIA();
  const data=part&&part.inlineData;
  if(!data||!['application/pdf','image/jpeg','image/png','image/webp'].includes(data.mimeType)||typeof data.data!=='string'||data.data.length>14000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(data.data))throw Error('Arquivo de transcrição inválido.');
  const modo=data.mimeType==='application/pdf'?'pdf':'imagem';
  const controller=new AbortController();let timeout;
  const tarefa=(async()=>{
    const [provider,credential]=await Promise.all([import(IA_PROVIDER_MODULE),obterConfiguracaoIAPessoal(user,modo)]);
    if(controller.signal.aborted)throw Error('timeout: transcrição cancelada.');
    if(usuario!==user)throw Error('A conta mudou. Abra a aba novamente.');
    const response=await provider.solicitar(window.Redacoes.promptTranscricao(),[part],controller.signal,onStatus,credential,12000,window.Redacoes.transcricaoSchema);
    if(usuario!==user)throw Error('A conta mudou. Abra a aba novamente.');
    return window.Redacoes.validarTranscricao(response);
  })();
  try{return await Promise.race([tarefa,new Promise((_,reject)=>{timeout=setTimeout(()=>{controller.abort();reject(Error('timeout: a transcrição demorou. Tente novamente.'));},120000);})]);}finally{clearTimeout(timeout);}
}
async function listarRedacoes(){
  const user=usuarioQuestoesIA();
  const snap=await getDocs(query(collection(db,'users',user.uid,'essays'),orderBy('atualizadoEm','desc'),limit(50)));
  if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
  const lista=[];snap.forEach(item=>{try{const raw=JSON.parse(item.data().conteudo);raw.id=item.id;lista.push(window.Redacoes.documento(raw));}catch(_){console.warn('Redação inválida ignorada.');}});return lista;
}
async function salvarRedacao(input){
  const user=usuarioQuestoesIA();if(!input.id)input.id=crypto.randomUUID();
  const now=new Date().toISOString(),clean=window.Redacoes.documento({...input,criadoEm:input.criadoEm||now,atualizadoEm:now});
  await setDoc(doc(db,'users',user.uid,'essays',clean.id),{tema:clean.tema,conteudo:JSON.stringify(clean),criadoEm:clean.criadoEm,atualizadoEm:now,excluidoEm:clean.excluidoEm});
  if(usuario!==user)throw new Error('A conta mudou. A redação foi salva na conta anterior.');return clean;
}

async function lerRedacaoPorId(essayId){
  const user=usuarioQuestoesIA();
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(String(essayId||'')))throw new Error('Identificador de redação inválido.');
  const snap=await getDoc(doc(db,'users',user.uid,'essays',essayId));
  if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
  if(!snap.exists())return null;
  const raw=JSON.parse(snap.data().conteudo);
  raw.id=snap.id;
  return window.Redacoes.documento(raw);
}
async function sha256Hex(texto){
  const data=new TextEncoder().encode(String(texto||''));
  const buf=await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function enviarRedacaoOpenBot(input){
  const user=usuarioQuestoesIA();
  if(!podeUsarOpenBotRedacoes(user))throw new Error('A correção automática via OpenBot está disponível apenas para as contas autorizadas.');
  const cleanCheck=window.Redacoes.preparar(input,true);
  const base=input&&input.avaliacao
    ? {...cleanCheck,id:'',avaliacao:null,criadoEm:'',atualizadoEm:'',corrigidaEm:'',excluidoEm:'',corretor:'',openbotRequestId:''}
    : {...input,...cleanCheck,excluidoEm:''};
  const saved=await salvarRedacao(base);
  if(usuario!==user)throw new Error('A conta mudou. A redação foi salva na conta anterior.');
  const contentHash=await sha256Hex(window.Redacoes.canonico(saved));
  const jobRef=doc(db,'users',user.uid,'essayCorrectionJobs',saved.id);
  const existingSnap=await getDoc(jobRef);
  if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
  const existing=existingSnap.exists()?(existingSnap.data()||{}):null;
  if(existing&&(existing.status==='queued'||existing.status==='processing')){
    return {essay:saved,job:existing,duplicated:true};
  }
  if(existing&&existing.status==='completed'&&existing.contentHash===contentHash){
    return {essay:saved,job:existing,duplicated:true};
  }
  if(existing&&existing.status!=='failed'){
    throw new Error('Esta redação já possui um envio registrado. Crie uma nova versão para corrigir novamente.');
  }
  const attempt=existing?(parseInt(existing.attempt,10)||1)+1:1;
  if(attempt>10)throw new Error('Limite de reenvios atingido para esta redação. Crie uma nova versão para tentar novamente.');
  const now=new Date().toISOString();
  const job={
    essayId:saved.id,
    requestId:'req-'+crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g,''),
    contentHash,
    tema:saved.tema,
    status:'queued',
    provider:'openbot',
    agent:'papiro',
    attempt,
    requestedAt:now,
    updatedAt:now,
    errorMessage:''
  };
  await setDoc(jobRef,job);
  if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
  return {essay:saved,job,duplicated:false};
}
async function listarFilaRedacoesOpenBot(){
  const user=usuarioQuestoesIA();
  if(!podeUsarOpenBotRedacoes(user))return {};
  const snap=await getDocs(collection(db,'users',user.uid,'essayCorrectionJobs'));
  if(usuario!==user)throw new Error('A conta mudou. Abra a aba novamente.');
  const map={};
  snap.forEach(item=>{map[item.id]={...(item.data()||{}),essayId:item.id};});
  return map;
}
function observarFilaRedacoesOpenBot(onChange,onError){
  const user=usuario||auth.currentUser;
  if(!user||!podeUsarOpenBotRedacoes(user))return ()=>{};
  const uid=user.uid;
  return onSnapshot(collection(db,'users',uid,'essayCorrectionJobs'),(snap)=>{
    if((usuario&&usuario.uid)!==uid)return;
    const map={};
    snap.forEach(item=>{map[item.id]={...(item.data()||{}),essayId:item.id};});
    try{onChange(map);}catch(e){console.warn('Erro ao atualizar fila OpenBot:',e);}
  },(err)=>{
    if(onError)onError(err);
  });
}

window.FirebaseSync = {
  iniciar, agendarEnvio, sincronizarAgora, login, logout, status, ativo, temEnvioPendente,
  autorizarNotebookGoogle,
  autorizarDriveGoogle,
  notebookLMPiloto: () => podeTestarNotebookLM(auth.currentUser),
  podeUsarOpenBotRedacoes: () => podeUsarOpenBotRedacoes(usuario || auth.currentUser),
  carregarCatalogoGlobal, observarCatalogoGlobal, publicarCatalogoGlobal, enviarPedidoEdital,
  carregarPedidosEdital, marcarPedidoAtendido, gerarFlashcardsIA, gerarQuestoesIA, explicarAlternativas, listarCadernosIA, salvarCadernoIA, excluirCadernoIA, statusIAPessoal, configurarIAPessoal, desativarGemini, configurarGroq, desativarGroq, configurarOpenRouter, desativarOpenRouter, iniciarOAuthOpenRouter, selecionarProvedorIA, corrigirRedacao, transcreverRedacao, listarRedacoes, salvarRedacao, lerRedacaoPorId, enviarRedacaoOpenBot, listarFilaRedacoesOpenBot, observarFilaRedacoesOpenBot, registrarPush,
  desativarPushAtual, pushConfigurado,
  listarBackupsNuvem, lerBackupNuvem
};
window.dispatchEvent(new CustomEvent('firebase-sync-ready'));

// Publica somente arquivos de execuÃƒÂ§ÃƒÂ£o rastreados pelo Git; nunca dados de usuÃƒÂ¡rio.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '..');
const out = path.join(root, '.hosting-dist');
const files = cp.execFileSync(
  'git',
  [
    'ls-files', '--',
    'index.html', 'manifest.json', 'sw.js',
    'css', 'js', 'data', 'assets', 'icons', 'calc',
    'extensions/notebooklm/gabaritei-notebooklm.zip',
    'extensions/notebooklm/icons/icon-48.png'
  ],
  { cwd: root, encoding: 'utf8' }
).trim().split(/\r?\n/).filter(Boolean);

if (!files.includes('index.html') || !files.includes('js/redacoes-ui.js') || !files.includes('js/notebooklm.js')) {
  throw Error('Commit/index incompleto: prepare os arquivos antes de publicar.');
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

let bytesAntes = 0;
const minificaveis = [];
for (const name of files) {
  const source = path.resolve(root, name);
  const target = path.resolve(out, name);
  if (!source.startsWith(root + path.sep) || !target.startsWith(out + path.sep) || !fs.lstatSync(source).isFile()) {
    throw Error('Arquivo fora da lista pÃƒÂºblica: ' + name);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
  bytesAntes += fs.statSync(target).size;
  if (/^(?:js|css|data)\/.*\.(?:js|css)$/.test(name)) {
    minificaveis.push(name);
  }
}

let minificado = false;
if (minificaveis.length && process.env.GABARITEI_NO_MINIFY !== '1') {
  try {
    const res = cp.spawnSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['-y', 'esbuild', '--minify', '--charset=utf8', '--allow-overwrite', '--outbase=.', '--outdir=.', ...minificaveis],
      { cwd: out, stdio: 'pipe', encoding: 'utf8', shell: process.platform === 'win32' }
    );
    if (res.status === 0) {
      minificado = true;
    } else {
      console.warn('Aviso: esbuild falhou, mantendo cÃƒÂ³pia sem minificar:', (res.stderr || '').slice(0, 300));
    }
  } catch (err) {
    console.warn('Aviso: minificaÃƒÂ§ÃƒÂ£o indisponÃƒÂ­vel:', err && err.message ? err.message : err);
  }
}

let bytesDepois = 0;
for (const name of files) {
  bytesDepois += fs.statSync(path.resolve(out, name)).size;
}
console.log(JSON.stringify({
  arquivos: files.length,
  bytesAntes,
  bytesDepois,
  economiaBytes: bytesAntes - bytesDepois,
  minificado,
  pasta: '.hosting-dist'
}));

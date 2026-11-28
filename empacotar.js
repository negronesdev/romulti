// Gera a versão portátil do ROMulti para testar em outro PC: dist/ROMulti-<versão>-win64.zip, com a pasta ROMulti\ e o
// ROMulti.exe dentro (descompactar e abrir; sem instalador). Mesmo caminho do PokeMulti (@electron/packager, Electron
// 44.8.0, código em app.asar). Sem certificado: o Windows mostra o aviso do SmartScreen na 1ª abertura.
// Os dados de quem usa (logins, config, registro) ficam em Documentos\ROMulti-dados do PC dele; nada daqui vai no zip.
// Uso: node empacotar.js
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const AQUI = __dirname;
const ELECTRON = '44.8.0';
const TMP = path.join(os.tmpdir(), 'romulti-build');
const DIST = path.join(AQUI, 'dist');
const ARQUIVOS = ['package.json', 'main.js', 'preload.js', 'sonda.js', 'mercado.js', 'hunts.js', 'toolbar.html', 'painel.html', 'radar.html', 'atualizar.js', 'atualizar-assinatura.js', 'doacao.html', 'qrcode.js'];
const q = s => `"${s}"`;
function rodar(cmd, cwd = AQUI) {
  try {
    return execSync(cmd, { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).toString();
  } catch (e) {
    console.error(`FALHOU: ${cmd.slice(0, 200)}\n${String(e.stdout ?? '').slice(-1500)}\n${String(e.stderr ?? '').slice(-2500)}`);
    process.exit(1);
  }
}

fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
const SRC = path.join(TMP, 'src'), PACK = path.join(TMP, 'pack');
fs.mkdirSync(SRC, { recursive: true });
for (const f of ARQUIVOS) fs.copyFileSync(path.join(AQUI, f), path.join(SRC, f));
for (const f of ARQUIVOS.filter(f => f.endsWith('.js'))) rodar(`node --check ${q(path.join(SRC, f))}`);

const versao = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8')).version;
console.log(`Empacotando ROMulti ${versao}…`);
rodar(`npx --yes @electron/packager ${q(SRC)} ROMulti --platform=win32 --arch=x64 --out=${q(PACK)} --overwrite --asar --electron-version=${ELECTRON} --app-version=${versao} --win32metadata.ProductName=ROMulti --win32metadata.FileDescription=ROMulti`);

const PASTA = path.join(PACK, 'ROMulti-win32-x64');
const FINAL = path.join(TMP, 'zip', 'ROMulti');
fs.mkdirSync(path.dirname(FINAL), { recursive: true });
fs.renameSync(PASTA, FINAL);
fs.copyFileSync(path.join(AQUI, 'LEIA-ME-amigo.txt'), path.join(FINAL, 'LEIA-ME.txt'));

fs.mkdirSync(DIST, { recursive: true });
const ZIP = path.join(DIST, `ROMulti-${versao}-win64.zip`);
fs.rmSync(ZIP, { force: true });
rodar(`powershell -NoProfile -Command "Compress-Archive -Path '${FINAL}' -DestinationPath '${ZIP}' -CompressionLevel Optimal"`);
const mb = (fs.statSync(ZIP).size / 1024 / 1024).toFixed(1);
console.log(`Pronto: ${ZIP} (${mb} MB)`);
console.log(`Pasta para testar antes de mandar: ${FINAL}`);

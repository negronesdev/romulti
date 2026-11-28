// Publica uma versão do ROMulti no GitHub (release com o zip para quem baixa e o código assinado para a atualização
// automática). Antes: subir o "version" do package.json e anotar o que mudou em NOVIDADES.md (seção "## <versão>").
// Uso: node publicar.js
// Precisa: gh (GitHub CLI) logado e a chave privada de assinatura, que NUNCA vai para o repositório:
//   %USERPROFILE%\Documents\ROMulti-chave\assinatura-privada.pem   (ou ROMULTI_CHAVE=<arquivo>)
// Sem a chave não dá para publicar atualização: guarde uma cópia dela num lugar seguro.
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mensagemAssinada, REPO } = require('./atualizar-assinatura.js');

const AQUI = __dirname;
const sh = (cmd, opts = {}) => String(execSync(cmd, { cwd: AQUI, stdio: ['ignore', 'pipe', 'inherit'], ...opts }) ?? '').trim();
const pare = msg => { console.error(`\nPAROU: ${msg}`); process.exit(1); };

const versao = JSON.parse(fs.readFileSync(path.join(AQUI, 'package.json'), 'utf8')).version;
const tag = `v${versao}`;
const chaveArq = process.env.ROMULTI_CHAVE || path.join(os.homedir(), 'Documents', 'ROMulti-chave', 'assinatura-privada.pem');
if (!fs.existsSync(chaveArq)) pare(`chave de assinatura não encontrada em ${chaveArq}`);

// O que mudou nesta versão (vai como texto do release)
const novidades = fs.readFileSync(path.join(AQUI, 'NOVIDADES.md'), 'utf8');
const secao = novidades.split(/^## /m).find(s => s.startsWith(versao));
if (!secao) pare(`anote o que mudou em NOVIDADES.md, numa seção "## ${versao}"`);

if (sh('git status --porcelain')) pare('há mudanças sem commit: faça o commit antes de publicar');
try { sh(`git rev-parse ${tag}`); pare(`a tag ${tag} já existe: suba o "version" do package.json`); } catch {}

console.log(`Publicando ROMulti ${versao}…`);
execSync('node empacotar.js', { cwd: AQUI, stdio: 'inherit' });

const DIST = path.join(AQUI, 'dist');
const pastaApp = path.join(os.tmpdir(), 'romulti-build', 'zip', 'ROMulti');
const zip = path.join(DIST, `ROMulti-${versao}-win64.zip`);
const asar = path.join(DIST, 'app.asar');
fs.copyFileSync(path.join(pastaApp, 'resources', 'app.asar'), asar);

// Assinatura: ed25519 sobre "ROMulti|<versão>|<sha256 do app.asar>" (o app confere com a chave pública dele)
const dados = fs.readFileSync(asar);
const sha = crypto.createHash('sha256').update(dados).digest('hex');
const chave = crypto.createPrivateKey(fs.readFileSync(chaveArq));
const sig = crypto.sign(null, mensagemAssinada(versao, sha), chave);
fs.writeFileSync(path.join(DIST, 'app.asar.sig'), sig.toString('base64'));
const electron = JSON.parse(fs.readFileSync(path.join(AQUI, 'package.json'), 'utf8')).devDependencies.electron;
fs.writeFileSync(path.join(DIST, 'atualizacao.json'), JSON.stringify({ versao, electron, sha256: sha }, null, 2));

// Confere com a chave pública que vai dentro do app, antes de subir
const { CHAVE_PUBLICA } = require('./atualizar-assinatura.js');
const pub = crypto.createPublicKey({ key: Buffer.from(CHAVE_PUBLICA, 'base64'), format: 'der', type: 'spki' });
if (!crypto.verify(null, mensagemAssinada(versao, sha), pub, sig)) pare('a assinatura não confere com a chave pública do app');

sh(`git tag ${tag}`);
sh(`git push origin HEAD ${tag}`);
const notas = path.join(os.tmpdir(), `romulti-notas-${versao}.md`);
fs.writeFileSync(notas, `## O que mudou\n${secao.split('\n').slice(1).join('\n').trim()}\n\n**Primeira vez?** Baixe o \`ROMulti-${versao}-win64.zip\`, descompacte e abra o \`ROMulti.exe\`. Quem já usa recebe esta versão sozinho.\n`);
const arquivos = [zip, asar, path.join(DIST, 'app.asar.sig'), path.join(DIST, 'atualizacao.json')].map(f => `"${f}"`).join(' ');
sh(`gh release create ${tag} ${arquivos} --repo ${REPO} --title "ROMulti ${versao}" --notes-file "${notas}"`, { stdio: 'inherit' });
console.log(`\nPronto: https://github.com/${REPO}/releases/tag/${tag}`);

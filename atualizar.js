// ⬆ Atualização automática pelo GitHub (28/11/2026, pedido do usuário).
// O ROMulti é portátil (pasta descompactada do zip), então a atualização troca só o código: o arquivo resources\app.asar.
// O Electron que vem no zip fica igual; se uma versão nova precisar de outro Electron, o app só avisa e abre a página
// para baixar o zip novo.
//
// Como funciona:
// 1. Ao abrir (depois de 1 min) e a cada 6 h, pergunta ao GitHub qual é o último release. Não vai nenhum dado no pedido.
// 2. Se for maior que esta versão, baixa o app.asar e a assinatura (app.asar.sig) do release e confere a assinatura com a
//    chave pública abaixo. A chave privada fica só no PC de quem publica (fora do repositório): mesmo com a conta do
//    GitHub invadida, ninguém consegue mandar um código que este app aceite. Sem assinatura válida, nada é trocado.
// 3. O arquivo conferido fica ao lado do atual (app.asar.novo). Ele entra quando o app fecha (um script espera o
//    ROMulti sair e troca o arquivo), ou na hora, pelo botão ⬆ da barra (reinicia; o 🔑 entra de novo nas contas).
// Rodando do código (npm start / Iniciar.bat), não faz nada: quem roda do código atualiza pelo git.
const { app, net, dialog, shell } = require('electron');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
// original-fs: o fs normal do Electron trata arquivos .asar como pastas
const ofs = require('original-fs');

const { REPO, CHAVE_PUBLICA, mensagemAssinada } = require('./atualizar-assinatura.js');

const partes = v => String(v).replace(/^v/, '').split('.').map(n => Number(n) || 0);
function maior(a, b) {
  const x = partes(a), y = partes(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

async function pegar(url, json) {
  const r = await net.fetch(url, { cache: 'no-store', headers: json ? { accept: 'application/vnd.github+json' } : {} });
  if (!r.ok) throw new Error(`o GitHub respondeu ${r.status}`);
  return json ? r.json() : Buffer.from(await r.arrayBuffer());
}

function criar({ log = () => {}, aoMudar = () => {} } = {}) {
  const recursos = process.resourcesPath;
  const atual = path.join(recursos, 'app.asar');
  const novo = path.join(recursos, 'app.asar.novo');
  // estado: { versao, pronta, precisaZip, pagina, erro }
  let estado = { versao: '' };
  let conferindo = false, aplicando = false;
  const empacotado = app.isPackaged && ofs.existsSync(atual);

  async function conferir() {
    if (!empacotado || conferindo || estado.pronta) return;
    conferindo = true;
    try {
      const rel = await pegar(`https://api.github.com/repos/${REPO}/releases/latest`, true);
      const versao = String(rel.tag_name || '').replace(/^v/, '');
      if (!/^\d+\.\d+\.\d+$/.test(versao) || !maior(versao, app.getVersion())) return;
      const pagina = rel.html_url || `https://github.com/${REPO}/releases/latest`;
      const asset = nome => (rel.assets || []).find(a => a.name === nome)?.browser_download_url;
      const info = asset('atualizacao.json') ? JSON.parse((await pegar(asset('atualizacao.json'))).toString('utf8')) : {};
      // Outro Electron: o app.asar novo não roda neste; só avisa
      if (!asset('app.asar') || !asset('app.asar.sig') || (info.electron && info.electron !== process.versions.electron)) {
        if (estado.versao !== versao) log(`⬆ versão ${versao} disponível; precisa baixar o zip novo (${info.electron ? `Electron ${info.electron}` : 'sem app.asar no release'})`);
        estado = { versao, precisaZip: true, pagina };
        return aoMudar(estado);
      }
      const dados = await pegar(asset('app.asar'));
      const sig = Buffer.from((await pegar(asset('app.asar.sig'))).toString('utf8').trim(), 'base64');
      const sha = crypto.createHash('sha256').update(dados).digest('hex');
      const chave = crypto.createPublicKey({ key: Buffer.from(CHAVE_PUBLICA, 'base64'), format: 'der', type: 'spki' });
      if (!crypto.verify(null, mensagemAssinada(versao, sha), chave, sig)) {
        log(`⬆ versão ${versao}: assinatura NÃO confere; nada foi trocado`);
        estado = { versao, erro: 'assinatura não confere', pagina };
        return aoMudar(estado);
      }
      ofs.writeFileSync(novo, dados);
      log(`⬆ versão ${versao} baixada e conferida (${Math.round(dados.length / 1024)} KB); entra ao fechar o app ou pelo botão ⬆`);
      estado = { versao, pronta: true, pagina };
      aoMudar(estado);
    } catch (e) {
      // Sem internet ou GitHub fora: tenta de novo na próxima rodada, em silêncio
      if (!/fetch|net::|ENOTFOUND/i.test(e.message)) log(`⬆ não deu para conferir a versão: ${e.message}`);
    } finally { conferindo = false; }
  }

  // Troca o app.asar depois que o ROMulti fecha. Um .cmd no %TEMP%, sem janela, tenta mover por até 2 min (o Windows só
  // solta o arquivo quando todos os processos do app saem). Com reabrir, abre o ROMulti de novo no fim.
  function aplicar(reabrir) {
    if (!estado.pronta || aplicando || !ofs.existsSync(novo)) return false;
    aplicando = true;
    const cmd = path.join(os.tmpdir(), `romulti-atualizar-${process.pid}.cmd`);
    const linhas = [
      '@echo off',
      'set /a n=0',
      ':tenta',
      `move /y "${novo}" "${atual}" >nul 2>&1 && goto feito`,
      'set /a n+=1',
      'if %n% geq 120 goto fim',
      'ping -n 2 127.0.0.1 >nul',
      'goto tenta',
      ':feito',
      reabrir ? `start "" "${process.execPath}"` : 'rem',
      ':fim',
      '(goto) 2>nul & del "%~f0"'
    ];
    ofs.writeFileSync(cmd, linhas.join('\r\n'));
    const p = spawn('cmd.exe', ['/d', '/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true });
    p.unref();
    log(`⬆ trocando para a versão ${estado.versao} ${reabrir ? 'e abrindo de novo' : 'quando o app terminar de fechar'}`);
    return true;
  }

  // Botão ⬆ da barra
  async function pedirAgora(janela) {
    if (estado.precisaZip || estado.erro) {
      const r = await dialog.showMessageBox(janela, {
        type: 'info', title: 'ROMulti', buttons: ['Abrir a página', 'Depois'], defaultId: 0, cancelId: 1,
        message: `Versão ${estado.versao} disponível`,
        detail: estado.erro
          ? 'A atualização automática não passou na conferência de segurança. Baixe o zip pela página oficial.'
          : 'Esta versão precisa do zip novo: baixe, descompacte por cima da pasta atual e abra. Seus logins e ajustes ficam em Documentos\\ROMulti-dados e continuam lá.'
      });
      if (r.response === 0) shell.openExternal(estado.pagina);
      return;
    }
    if (!estado.pronta) return;
    const r = await dialog.showMessageBox(janela, {
      type: 'question', title: 'ROMulti', buttons: ['Reiniciar agora', 'Quando eu fechar', 'Ver o que mudou'], defaultId: 0, cancelId: 1,
      message: `A versão ${estado.versao} já foi baixada e conferida`,
      detail: 'Ela entra quando o app reinicia. Reiniciando agora, as contas saem do jogo; com o 🔑 ligado, elas entram de novo sozinhas.'
    });
    if (r.response === 2) shell.openExternal(estado.pagina);
    if (r.response === 0 && aplicar(true)) app.quit();
  }

  function ligar() {
    if (!empacotado) { log('⬆ rodando do código: a atualização automática fica desligada'); return; }
    // Sobra de uma troca que não terminou (o .novo só existe enquanto espera); confere de novo do zero
    try { if (ofs.existsSync(novo)) ofs.unlinkSync(novo); } catch {}
    setTimeout(conferir, 60e3);
    setInterval(conferir, 6 * 3600e3);
  }

  return { ligar, conferir, aplicar, pedirAgora, estado: () => estado };
}

module.exports = { criar };

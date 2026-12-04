// ROMulti — 4 contas do Ragnarok Classic Idle em abas internas, cada uma com sessão isolada.
// Fase 1: as 4 contas, lives da Twitch pelo "Assista e ganhe" do jogo, voto e vigias.
const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { SONDA, IR_AO_LIDER, OK_DA_RECUSA, ACORDAR, ANIMACOES, CONFIRMAR_VOTO, ASSISTIR_LIVE, ABRIR_VOTO, ECONOMIA, PERFIL, ENTRAR_SOCIAL, ESCOLHER_PERSONAGEM, PASSO_DO_PROVEDOR, GRAVAR_CONTA_GOOGLE } = require('./sonda.js');
const Mercado = require('./mercado.js');
const Hunts = require('./hunts.js');
const Atualizar = require('./atualizar.js');
let atualizador = null;

// ---------- Pasta de dados em Documentos ----------
// Igual ao PokeMulti: o que um app aberto pelo Claude grava no AppData fica numa camada do sandbox dele, e o app
// aberto com dois cliques não enxerga (os logins "somem"). Documentos não tem esse problema.
{
  // ROMULTI_DADOS: outra pasta, para testar sem mexer nos logins de verdade
  const dados = process.env.ROMULTI_DADOS || path.join(app.getPath('documents'), 'ROMulti-dados');
  try {
    fs.mkdirSync(dados, { recursive: true });
    app.setPath('userData', dados);
    app.setPath('crashDumps', path.join(dados, 'Crashpad'));
  } catch {}
}

// Só para testes: ROMULTI_DEPURAR=1 abre a porta do DevTools para um script de fora ler as páginas
if (process.env.ROMULTI_DEPURAR) app.commandLine.appendSwitch('remote-debugging-port', process.env.ROMULTI_DEPURAR === '1' ? '9333' : process.env.ROMULTI_DEPURAR);

const appLog = msg => {
  try {
    const f = path.join(app.getPath('userData'), 'app.log');
    try { if (fs.statSync(f).size > 2 * 1024 * 1024) fs.renameSync(f, f + '.old'); } catch {}
    fs.appendFileSync(f, `${new Date().toLocaleString('pt-BR')}  ${msg}\n`);
  } catch {}
};
process.on('uncaughtException', err => appLog(`ERRO não tratado: ${err?.stack || err}`));
process.on('unhandledRejection', err => appLog(`ERRO de promessa: ${err?.stack || err}`));
app.on('render-process-gone', (_e, wc, d) => {
  let url = ''; try { url = new URL(wc.getURL()).host; } catch {}
  appLog(`página caiu: ${url} motivo=${d.reason} código=${d.exitCode}`);
});

const GAME_URL = 'https://play.roclassicidle.com.br/';
const TOTAL = 4;
const BAR_H = 44;
const nome = i => cfg.names[i] || `Conta ${i + 1}`;

// ---------- Config ----------
const cfgPath = () => path.join(app.getPath('userData'), 'config.json');
const defaults = {
  names: ['Conta 1', 'Conta 2', 'Conta 3', 'Conta 4'],
  active: 0,
  grid: false,          // as 4 contas à vista ao mesmo tempo (2x2)
  gridZoom: 0.6,        // zoom do jogo em cada quadro da grade
  gridFps: 10,          // quadros/s das contas não selecionadas na grade
  fpsVista: 30,         // quadros/s da conta à vista (0 = sem limite)
  fundoFps: 5,          // quadros/s das contas fora da tela (rodando, mas sem ninguém olhando)
  muteHidden: true,     // só a conta à vista toca som
  ultra: false,         // 🍃 movimento reduzido + páginas ocultas desaceleradas
  lives: { auto: [false, false, false, false] }, // 📺 Assista e ganhe automático, por conta
  vigias: true,         // 🛟 recarregar conta caída, presa no carregamento ou parada
  avisos: true,         // 🔔 avisos do Windows (morte, peso, voto liberado)
  // 🔑 Como cada conta entrou da última vez (gravado quando a pessoa entra): provedor ('google' | 'discord'), a conta do
  // Google escolhida e o personagem. Só nomes; nenhuma senha passa pelo app.
  entrada: [{}, {}, {}, {}],
  reentrarAuto: false,  // entrar de novo sozinho quando a conta cair para a tela de entrada
  votoAuto: true,       // 🗳 votar sozinho quando o jogo libera o voto
  // Contas fora do voto (sem votar sozinho e sem aviso): botão direito no 🗳 da aba. Em 29/11/2026 o usuário pediu para
  // ignorar a Conta 4, em que o jogo não contabiliza o voto.
  votoIgnorar: [false, false, false, false],
  // 🍃 O perfil de gráficos que cada conta tinha antes do Ultra leve pôr "Muito leve" (pelo nome do personagem): volta
  // quando o 🍃 é desligado. Em 29/11/2026 um amigo desligou o 🍃 e o jogo continuou pixelado.
  perfilAntes: {},
  autoAcordar: true,    // 😴 acordar quando o jogo põe o personagem para dormir (30 min parado na cidade)
  voltarAoLider: true,  // 🌀 depois de morrer e voltar à cidade, teleportar até o líder do grupo
  bounds: { width: 1360, height: 820 }
};
let cfg = structuredClone(defaults);
function loadCfg() {
  try {
    const lido = JSON.parse(fs.readFileSync(cfgPath(), 'utf8'));
    cfg = { ...structuredClone(defaults), ...lido, lives: { ...defaults.lives, ...(lido.lives || {}) } };
    cfg.entrada = [0, 1, 2, 3].map(i => (cfg.entrada?.[i] && typeof cfg.entrada[i] === 'object' ? cfg.entrada[i] : {}));
  } catch { cfg = structuredClone(defaults); }
}
function saveCfg() {
  try { fs.writeFileSync(cfgPath(), JSON.stringify(cfg, null, 2)); } catch {}
}

// ---------- Chromium ----------
// CalculateNativeWinOcclusion: não congela ao minimizar. IntensiveWakeUpThrottling: sem isso, página escondida há 5+ min
// acorda os timers 1x por minuto, e o jogo (que manda sinal de vida e o "assistindo" a cada 55 s) cai ou para de contar.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=768');

let win, bar;
const views = [];
const liveViews = [null, null, null, null]; // a live da Twitch aberta por cada conta (fora da tela, sem som)
let active = 0;

// ---------- Layout ----------
function layout() {
  if (!win) return;
  const [W, h] = win.getContentSize();
  bar.setBounds({ x: 0, y: 0, width: W, height: BAR_H });
  const area = Math.max(0, h - BAR_H);
  if (cfg.grid) {
    const gap = 2, cw = Math.floor((W - gap) / 2), ch = Math.floor((area - gap) / 2);
    views.forEach((v, i) => v.setBounds({ x: (i % 2) * (cw + gap), y: BAR_H + Math.floor(i / 2) * (ch + gap), width: cw, height: ch }));
  } else {
    // As contas que não estão à vista ficam "visíveis" FORA da janela, no mesmo tamanho. Medido em 26/11/2026: uma view
    // escondida (setVisible false) recebe 0 quadros de animação, e o motor do jogo anda pelos quadros. Fora da tela ela
    // segue rodando, no limite de quadros do fundo.
    // A conta que está ENTRANDO (🔑) fica dentro da janela, atrás da conta à vista: fora da tela, o carregamento do mapa
    // depois do "Entrar em Midgard" levava de 3 a 5 min; trazida para a tela, a conta entrava em segundos (26/11/2026).
    const dentro = { x: 0, y: BAR_H, width: W, height: area };
    // O mesmo vale para a conta carregando um mapa (morreu e voltou para a cidade, teleporte): de madrugada em 27/11/2026,
    // contas fora da tela ficaram presas assim até a vigia recarregar.
    // E para a conta que ainda nem entrou (app recém-aberto, recarga da vigia): em 27/11/2026 as Contas 2 e 3, recarregadas
    // fora da tela, ficaram mais de 5 min no carregamento sem chegar nem à tela de entrada.
    const carregando = i => estado[i]?.fase === 'carregando';
    views.forEach((v, i) => v.setBounds(i === active || reentrando[i] || carregando(i) ? dentro : { x: W + 50, y: BAR_H, width: W, height: area }));
    // A conta à vista sempre por cima (adicionar de novo uma view que já está na janela só a traz para a frente)
    if (layout.naFrente !== active) { try { win.contentView.addChildView(views[active]); layout.naFrente = active; } catch {} }
  }
  // A live fica "à vista" FORA da janela: o player da Twitch não toca escondido, mas toca assim, sem aparecer.
  // No tamanho de uma janela normal, para a página não trocar para o modo celular.
  // Pequena (480x270): o player da Twitch escolhe a qualidade pelo tamanho, e ninguém vê essa live mesmo. O jogo conta o
  // tempo pelo sinal dele, não pelos pontos do canal, então o chat da Twitch (que some na página estreita) não importa.
  liveViews.forEach(v => v && v.setBounds({ x: W + 50, y: 0, width: 480, height: 270 }));
}

// ---------- Limite de quadros por segundo ----------
// Troca o requestAnimationFrame da página (e do quadro do jogo) por um que só deixa passar N quadros por segundo.
// O mapa do jogo é WebGL desenhado a cada quadro: é o que mais pesa com 4 contas.
const FPS_SCRIPT = `(() => {
  const instalar = w => {
    if (!w || w.__romFps) return;
    const raf = w.requestAnimationFrame.bind(w), caf = w.cancelAnimationFrame.bind(w);
    // Espera a vez com setTimeout e só então pede o quadro. O jeito antigo pedia quadro a cada vsync (60 por segundo) e
    // pulava os que sobravam: no banco de teste de 04/12/2026 (WebGL a 15 quadros/s), a página caiu de 4% para 2% de um
    // núcleo, com o mesmo desenho. Ganho pequeno por conta, mas em todas.
    const map = new Map(); let seq = 0, last = -1e9;
    w.__romFps = { get limit() { return window.__romFpsLimite || 0; } };
    w.requestAnimationFrame = cb => {
      const id = ++seq;
      const lim = window.__romFpsLimite || 0;
      const falta = lim ? 1000 / lim - 2 - (performance.now() - last) : 0;
      const vai = () => map.set(id, { r: raf(ts => { map.delete(id); last = performance.now(); cb(ts); }) });
      if (falta > 4) map.set(id, { t: setTimeout(vai, falta) }); else vai();
      return id;
    };
    w.cancelAnimationFrame = id => {
      const x = map.get(id); if (!x) return;
      if (x.t != null) clearTimeout(x.t);
      if (x.r != null) caf(x.r);
      map.delete(id);
    };
  };
  instalar(window);
  const noQuadro = () => { try { const f = document.querySelector('iframe[src*="quadro.html"]'); if (f && f.contentWindow) instalar(f.contentWindow); } catch {} };
  noQuadro();
  if (!window.__romFpsVigia) {
    window.__romFpsVigia = true;
    // O quadro do jogo pode ser recriado (troca de personagem, recarga interna): reinstala
    setInterval(noQuadro, 5000);
  }
})();`;
// Entrando de novo (🔑), a conta fora de vista usa 30 quadros/s: a 5, o carregamento do jogo levava 140 s (26/11/2026)
// Janela sem foco: a conta à vista cai para no máximo 10 quadros/s. Com um monitor só, o ROMulti e o Pokeidle Multi se
// cobrem, e a janela de trás seguia desenhando no limite normal (a detecção de janela coberta fica desligada, para não
// congelar minimizado). A conta entrando (🔑) segue a 30.
const FPS_SEM_FOCO = 10;
const semFoco = () => !!win && !win.isDestroyed() && !win.isFocused();
const fpsFor = i => {
  if (reentrando[i] && i !== active) return 30;
  const f = i === active ? cfg.fpsVista : cfg.grid ? cfg.gridFps : cfg.fundoFps;
  return semFoco() ? Math.min(f || FPS_SEM_FOCO, FPS_SEM_FOCO) : f;
};
function applyFps(wc, i) {
  if (wc.isDestroyed()) return;
  wc.executeJavaScript(`window.__romFpsLimite = ${Number(fpsFor(i)) || 0}; ${FPS_SCRIPT}`).catch(() => {});
}

// 🍃 Movimento reduzido pelo debugger do Electron (o mesmo pedido do DevTools ao emular a mídia)
function aplicarMovimento(wc) {
  if (wc.isDestroyed()) return;
  const d = wc.debugger;
  try { if (!d.isAttached()) { if (!cfg.ultra) return; d.attach('1.3'); } } catch { return; }
  d.sendCommand('Emulation.setEmulatedMedia', { features: cfg.ultra ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] })
    .then(() => { if (!cfg.ultra && d.isAttached()) d.detach(); })
    .catch(() => {});
}

function applyVisibility(focus = true) {
  layout();
  views.forEach((v, i) => {
    v.setVisible(true); // todas "visíveis"; as que não estão à vista ficam fora da janela (ver layout)
    const wc = v.webContents;
    wc.setAudioMuted(cfg.muteHidden ? i !== active : false);
    // Sem desacelerar as contas: fora da tela, desaceleradas, elas parariam de andar
    wc.setBackgroundThrottling(false);
    if (!wc.isDestroyed()) wc.setZoomFactor(cfg.grid ? cfg.gridZoom : 1);
    applyFps(wc, i);
  });
  if (focus) views[active].webContents.focus();
  pushState();
  // Troca de conta à vista ou de grade: a que aparece sai da economia, a que some entra (com o 🍃 ligado)
  if (cfg.ultra || ultra.some(u => u.ecoNossa)) aplicarUltra();
}

// ---------- Estado lido do jogo (sonda) ----------
// A cada 10 s, cada conta responde o que a tela do jogo mostra: fase (entrada, carregando, no jogo), personagem,
// nível, HP, peso, zeny, conexão, Auto Caça, morte, voto liberado e a live (vinculada, contando, minutos de hoje).
const estado = [{}, {}, {}, {}];
const vigia = [0, 1, 2, 3].map(() => ({ semConexaoDesde: 0, carregandoDesde: 0, expParadaDesde: 0, ultimaExp: '', tentativas: 0, ultimaRecarga: 0, avisos: {} }));

async function sondar(i) {
  const wc = views[i]?.webContents;
  if (!wc || wc.isDestroyed() || wc.isLoading()) { estado[i] = { fase: 'carregando' }; return; }
  try {
    estado[i] = (await wc.executeJavaScript(SONDA, true)) || { fase: 'desconhecida' };
  } catch (e) {
    estado[i] = { fase: 'erro', erro: String(e?.message || e).slice(0, 120) };
  }
}

async function cicloSonda() {
  for (let i = 0; i < TOTAL; i++) {
    const faseAntes = estado[i].fase;
    await sondar(i);
    const e = estado[i];
    // Entrou ou saiu de um carregamento: a conta vai para dentro da janela (atrás da à vista) ou volta para fora
    if ((faseAntes === 'carregando') !== (e.fase === 'carregando')) layout();
    if (e.fase === 'jogo' && e.personagem && !reentrando[i]) gravarEntrada(i, 'personagem', e.personagem);
    if (e.fase === 'jogo' && e.caca) {
      hunts.registrar(i, e.personagem, e.classe, e.baseNivel, e.caca);
      e.sessao = hunts.resumoSessao(e.caca);
    }
    try { vigiar(i); } catch (e) { appLog(`vigia ${i + 1}: ${e?.stack || e}`); }
    try { await cuidarDaLive(i); } catch (e) { appLog(`live ${i + 1}: ${e?.stack || e}`); }
    if (estado[i].fase !== 'jogo') ultra[i].perfilFeito = false; // saiu do jogo: na próxima entrada, aplica de novo
    else if (cfg.ultra || ultra[i].ecoNossa) aplicarUltraNa(i).catch(() => {});
  }
  pushState();
  enviarPainel();
}

// ---------- 📊 Painel (contas + Melhor hunt) e 📡 Radar ----------
let mercado, hunts;
let painelWin = null, radarWin = null, painelFiltro = '';

function janelaFerramenta(arquivo, titulo, largura, altura, aoCarregar) {
  const w = new BrowserWindow({
    width: largura, height: altura, minWidth: 520, minHeight: 360, title: titulo, autoHideMenuBar: true, backgroundColor: '#15171c',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  });
  w.loadFile(path.join(__dirname, arquivo));
  w.webContents.on('did-finish-load', aoCarregar);
  w.on('page-title-updated', ev => ev.preventDefault());
  return w;
}

function enviarPainel() {
  if (!painelWin || painelWin.isDestroyed()) return;
  painelWin.webContents.send('painel', {
    contas: estado.map((e, i) => ({
      nome: nome(i), fase: e.fase, personagem: e.personagem, classe: e.classe, nivel: e.baseNivel, basePct: e.basePct,
      classeNivel: e.classeNivel, classePct: e.classePct, hp: e.hp, hpMax: e.hpMax, peso: e.peso, pesoMax: e.pesoMax,
      zeny: e.zeny, conectado: e.conectado, ping: e.ping, autoCaca: e.autoCaca, morto: e.morto, mapa: e.mapa,
      live: e.live ? { contando: e.live.contando, canal: e.live.canalDoJogo, minutos: e.live.minutos, meta: e.live.meta, vinculada: e.live.vinculada } : null,
      liveAuto: cfg.lives.auto[i], votoLiberado: e.votoLiberado, sessao: e.sessao || null
    })),
    ranking: hunts.ranking(painelFiltro),
    personagens: hunts.personagens(),
    filtro: painelFiltro,
    precosEm: mercado.estado().precosEm,
    desempenho: desempenho(),
    economia: estado.map(e => !!e.economia),
    ultra: cfg.ultra
  });
}
function abrirPainel() {
  if (painelWin && !painelWin.isDestroyed()) { painelWin.show(); painelWin.focus(); return; }
  painelWin = janelaFerramenta('painel.html', 'ROMulti · Painel', 1000, 640, enviarPainel);
}

function enviarRadar() {
  if (!radarWin || radarWin.isDestroyed()) return;
  radarWin.webContents.send('radar', mercado.estado());
}
function abrirRadar() {
  if (radarWin && !radarWin.isDestroyed()) { radarWin.show(); radarWin.focus(); return; }
  radarWin = janelaFerramenta('radar.html', 'ROMulti · Radar do Mercado', 860, 600, enviarRadar);
}

function avisoGeral(titulo, corpo, aoClicar) {
  appLog(`🔔 ${titulo} — ${corpo}`);
  if (!cfg.avisos || !Notification.isSupported()) return;
  const n = new Notification({ title: `ROMulti · ${titulo}`, body: corpo });
  if (aoClicar) n.on('click', aoClicar);
  n.show();
}

// ---------- 🍃 Ultra leve com as opções do próprio jogo ----------
// Medido em 26/11/2026 com as 4 contas no jogo e uma live: 3,4 núcleos e 4,8 GB, metade no processo da placa de vídeo
// (o mapa WebGL de cada conta). Com o 🍃 ligado:
//  • toda conta que entra no jogo recebe o perfil "Muito leve" do jogo (1 vez por carga da página; fica gravado nela);
//  • a conta que não está à vista entra na Economia de energia do jogo (ele para de desenhar o mapa; caçada e Bot
//    seguem), e a que aparece sai dela na hora;
//  • desligando o 🍃, só sai da economia a conta em que o app a ligou, e o perfil volta ao que a conta tinha antes
//    (guardado ao ligar; sem registro, "Equilibrado (padrão)" do jogo).
const ultra = [0, 1, 2, 3].map(() => ({ perfilFeito: false, ecoNossa: false, ocupado: false }));
const naTela = i => cfg.grid || i === active;

async function aplicarUltraNa(i) {
  const u = ultra[i], e = estado[i], wc = views[i]?.webContents;
  if (!wc || wc.isDestroyed() || e.fase !== 'jogo' || u.ocupado) return;
  u.ocupado = true;
  try {
    if (cfg.ultra && !u.perfilFeito) {
      const r = await wc.executeJavaScript(PERFIL('muito-leve'), true).catch(err => ({ ok: false, motivo: String(err?.message || err) }));
      u.perfilFeito = !!r?.ok;
      if (r?.ok && e.personagem && !cfg.perfilAntes[e.personagem]) { cfg.perfilAntes[e.personagem] = r.antes; saveCfg(); }
      appLog(`🍃 ${nome(i)}: perfil ${r?.ok ? `Muito leve${r.antes !== r.depois ? ` (era ${r.antes})` : ' (já estava)'}` : `não aplicado: ${r?.motivo || '?'}`}`);
    }
    const querEco = cfg.ultra && !naTela(i);
    if (querEco && !e.economia) {
      const r = await wc.executeJavaScript(ECONOMIA(true), true).catch(() => null);
      if (r?.ok) { u.ecoNossa = true; e.economia = true; appLog(`🍃 ${nome(i)}: economia de energia ligada (fora de vista)`); }
    } else if (!querEco && e.economia && (naTela(i) || u.ecoNossa)) {
      // Sai da economia: a conta apareceu na tela, ou o 🍃 foi desligado numa conta em que o app a ligou
      const r = await wc.executeJavaScript(ECONOMIA(false), true).catch(() => null);
      if (r?.ok) { u.ecoNossa = false; e.economia = false; appLog(`🍃 ${nome(i)}: economia de energia desligada`); }
    }
    // As animações infinitas do menu do jogo (efeitos de evento) seguem a 60 quadros/s na economia e custavam ~0,8
    // núcleo por conta (29/11/2026). Com o 🍃 ficam pausadas em todas as contas, também na que está na tela (pedido do
    // usuário em 29/11/2026: os enfeites param, o jogo não); a cada ciclo, porque janelas novas trazem animações novas.
    // Desligando o 🍃, voltam a animar.
    if (cfg.ultra) {
      const r = await wc.executeJavaScript(ANIMACOES(true), true).catch(() => null);
      if (r?.n && !u.animPausadas) appLog(`🍃 ${nome(i)}: ${r.n} animações sem fim pausadas`);
      if (r) u.animPausadas = true;
    } else if (u.animPausadas) {
      await wc.executeJavaScript(ANIMACOES(false), true).catch(() => null);
      u.animPausadas = false;
    }
  } finally { u.ocupado = false; }
}
function aplicarUltra() { for (let i = 0; i < TOTAL; i++) aplicarUltraNa(i).catch(() => {}); }

// 🍃 desligado: cada conta no jogo volta ao perfil de antes (ou ao padrão do jogo, se o app não viu o de antes)
async function restaurarPerfis() {
  for (let i = 0; i < TOTAL; i++) {
    const u = ultra[i], e = estado[i], wc = views[i]?.webContents;
    u.perfilFeito = false;
    if (!wc || wc.isDestroyed() || e.fase !== 'jogo') continue;
    const volta = (e.personagem && cfg.perfilAntes[e.personagem]) || 'equilibrado';
    const r = await wc.executeJavaScript(PERFIL(volta), true).catch(() => null);
    if (r?.ok && e.personagem) { delete cfg.perfilAntes[e.personagem]; saveCfg(); }
    appLog(`🍃 ${nome(i)}: perfil de volta para ${volta}${r?.ok ? '' : ` (não deu: ${r?.motivo || '?'})`}`);
  }
}

// ---------- 🔑 Entrar de novo com 1 clique ----------
// O jogo não guarda o login (recarregou, volta para a entrada). Mas cada conta do app guarda a própria sessão do Google e
// do Discord, e o login social do jogo não tem a verificação da Cloudflare. Então o app refaz o que a pessoa fez:
// "Entrar com Google/Discord" → escolher a conta do Google gravada (ou "Autorizar" no Discord) → o mesmo personagem.
// Nunca digita senha: se o provedor pedir senha ou código, para, mostra a conta e avisa.
const reentrando = [null, null, null, null]; // { desde, passos, ultimoPasso }
const reentradasNaHora = [[], [], [], []];

// 🔧 Manutenção do jogo. Em 01/12/2026 o jogo ficou em manutenção das 8h às 10h: as 4 contas caíram juntas e o login
// pelo Google passou a ser recusado em todas ("não deu para entrar sozinho desta vez"). O app desistia de cada uma
// depois de 4 recusas e as contas ficavam paradas até alguém reabrir. Agora: 3 contas (ou todas, se forem menos) com
// 2 recusas seguidas em 10 min = servidor fora. O app para de insistir, testa a entrada com UMA conta a cada 5 min e,
// quando ela entra, faz as outras entrarem, uma a cada 20 s. Na reabertura do app a recusa costuma ser 1 só (passa na
// 2ª tentativa), por isso a regra pede 2 por conta.
const recusada = [null, null, null, null]; // { em, n } da última recusa de cada conta
let manutencao = null; // { desde, proximo, testes, avisouDemora }
const MANUT_TESTE = 5 * 60e3;

function podeReentrar(i) { return !!cfg.entrada[i]?.provedor; }

function reentrar(i, motivo = 'pedido') {
  if (!podeReentrar(i)) { avisoBarra(`🔑 ${nome(i)}: entre uma vez pelo Google ou pelo Discord para o app aprender`); return; }
  if (reentrando[i]) return;
  reentrando[i] = { desde: Date.now(), passos: [], ultimoPasso: 0 };
  // Cada passo anotado com os segundos desde o início, para achar onde a entrada demora
  const r0 = reentrando[i]; r0.passos.push = function (p) { return Array.prototype.push.call(this, `${p}@${Math.round((Date.now() - r0.desde) / 1000)}s`); };
  applyFps(views[i].webContents, i);
  layout(); // entra atrás da conta à vista, dentro da janela
  appLog(`🔑 ${nome(i)}: entrando de novo (${cfg.entrada[i].provedor}, ${motivo})`);
  avisoBarra(`🔑 ${nome(i)}: entrando de novo…`);
  passoDaReentrada(i);
}

function fimDaReentrada(i, ok, porque) {
  const r = reentrando[i];
  if (!r) return;
  reentrando[i] = null;
  applyFps(views[i].webContents, i);
  layout(); // volta para fora da tela
  const seg = Math.round((Date.now() - r.desde) / 1000);
  appLog(`🔑 ${nome(i)}: ${ok ? `entrou de novo em ${seg} s` : `não entrou sozinha (${porque})`} · passos: ${r.passos.join(' → ') || '-'}`);
  if (ok) { avisoBarra(`🔑 ${nome(i)}: de volta ao jogo (${seg} s)`); if (manutencao) sairDaManutencao(i); }
  else if (r.teste) { if (manutencao) manutencao.proximo = Date.now() + MANUT_TESTE; appLog('🔧 o jogo ainda recusa a entrada; novo teste em 5 min'); }
  else if (!manutencao) { select(i); win.show(); avisar(i, 'reentrar', 'Não consegui entrar sozinho', porque, 1); }
  pushState();
}

async function passoDaReentrada(i) {
  const r = reentrando[i];
  if (!r) return;
  const prazo = (r.recusas ? 12 : 6) * 60e3;
  if (Date.now() - r.desde > prazo) return fimDaReentrada(i, false, `passaram ${prazo / 60e3} min sem chegar ao jogo`);
  if (Date.now() - r.ultimoPasso < 1500) return;
  r.ultimoPasso = Date.now();
  const wc = views[i].webContents;
  if (wc.isLoading()) return;
  const ent = cfg.entrada[i];
  let res = null;
  try {
    const host = new URL(wc.getURL()).hostname;
    if (!host.endsWith('roclassicidle.com.br')) {
      res = await wc.executeJavaScript(PASSO_DO_PROVEDOR(ent.google), true);
      if (res?.acao === 'clicou') r.passos.push(res.em);
      if (res?.acao === 'pede-pessoa') return fimDaReentrada(i, false, res.motivo === 'senha-ou-codigo' ? 'o provedor pediu senha ou código: confirme na conta' : res.motivo === 'varias-contas-google' ? 'há várias contas do Google: escolha a certa uma vez' : 'o Discord pediu login');
      return;
    }
    const e = await wc.executeJavaScript(SONDA, true);
    estado[i] = e || estado[i];
    if (e?.fase === 'jogo') return fimDaReentrada(i, true);
    if (e?.fase === 'entrada') {
      if (r.passos.filter(p => p.startsWith('botao-social')).length >= 3 + (r.recusas || 0)) return fimDaReentrada(i, false, 'o botão de entrar não levou ao provedor');
      res = await wc.executeJavaScript(ENTRAR_SOCIAL(ent.provedor), true);
      if (res?.ok) { r.passos.push('botao-social'); r.ultimoPasso = Date.now() + 3000; }
      else if (res?.motivo === 'provedor-fora-do-ar') return fimDaReentrada(i, false, `o login pelo ${ent.provedor} está fora do ar no jogo`);
      return;
    }
    if (e?.fase === 'personagens') {
      if (!ent.personagem) return fimDaReentrada(i, false, 'escolha o personagem (o app ainda não sabe qual)');
      if (r.passos.filter(p => p.startsWith('personagem')).length >= 3) return fimDaReentrada(i, false, 'não consegui escolher o personagem');
      res = await wc.executeJavaScript(ESCOLHER_PERSONAGEM(ent.personagem), true);
      r.passos.push(`personagem:${res?.ok ? res.como : res?.motivo}`);
      if (!res?.ok) appLog(`🔑 ${nome(i)}: tela de personagens: ${JSON.stringify(res).slice(0, 300)}`);
      r.ultimoPasso = Date.now() + 3000;
    }
    // Servidor recusou a entrada depois do Google/Discord (ao reabrir o app logo depois de fechar, a sessão antiga ainda
    // está presa no servidor): OK na caixa e nova tentativa daqui a 40 s, uma conta de cada vez; no máximo 4 recusas.
    if (e?.fase === 'carregando' && r.passos.some(p => p.startsWith('conta-google') || p.startsWith('botao-social'))) {
      res = await wc.executeJavaScript(OK_DA_RECUSA, true);
      if (res?.recusa) {
        r.recusas = (r.recusas || 0) + 1;
        r.passos.push('recusado');
        recusada[i] = { em: Date.now(), n: r.recusas };
        if (r.teste) return fimDaReentrada(i, false, 'o jogo ainda recusa a entrada');
        if (entrarEmManutencao()) return;
        if (r.recusas > 4) return fimDaReentrada(i, false, 'o jogo recusou a entrada 4 vezes seguidas');
        appLog(`🔑 ${nome(i)}: o jogo recusou a entrada (${r.recusas}ª vez); tento de novo em ${40 + i * 10} s`);
        r.ultimoPasso = Date.now() + (40 + i * 10) * 1000;
      }
    }
  } catch (err) {
    appLog(`🔑 ${nome(i)}: erro no passo: ${err?.message || err}`);
  }
}
setInterval(() => { for (let i = 0; i < TOTAL; i++) if (reentrando[i]) passoDaReentrada(i).catch(() => {}); }, 2000);

// 🔧 Várias contas recusadas ao mesmo tempo: o problema é o servidor, não a conta
function entrarEmManutencao() {
  if (manutencao) return true;
  if (!cfg.reentrarAuto) return false;
  const agora = Date.now();
  const contas = [...Array(TOTAL).keys()].filter(podeReentrar);
  const recusadas = contas.filter(j => recusada[j] && recusada[j].n >= 2 && agora - recusada[j].em < 10 * 60e3);
  if (contas.length < 2 || recusadas.length < Math.min(3, contas.length)) return false;
  manutencao = { desde: agora, proximo: agora + MANUT_TESTE, testes: 0, avisouDemora: false };
  for (const j of contas) if (reentrando[j]) fimDaReentrada(j, false, 'servidor em manutenção ou fora do ar');
  notificar('O jogo está recusando a entrada de todas as contas', 'Deve ser manutenção. Testo a cada 5 min e entro sozinho quando voltar');
  appLog(`🔧 ${recusadas.length} contas recusadas ao mesmo tempo: servidor em manutenção ou fora do ar`);
  pushState();
  return true;
}

function sairDaManutencao(i) {
  const min = Math.round((Date.now() - manutencao.desde) / 60e3);
  manutencao = null;
  recusada.fill(null);
  notificar('O jogo voltou', `${nome(i)} entrou depois de ${min} min fora; as outras contas entram em seguida`);
  let k = 0;
  for (let j = 0; j < TOTAL; j++) {
    if (j === i || !podeReentrar(j) || reentrando[j] || estado[j]?.fase === 'jogo') continue;
    setTimeout(() => {
      if (estado[j]?.fase === 'jogo' || reentrando[j]) return;
      views[j].webContents.reload(); // tira a caixa da recusa e volta para a tela de entrada
      setTimeout(() => reentrar(j, 'o jogo voltou'), 6000);
    }, 3000 + (k++) * 20e3);
  }
  pushState();
}

// Teste da manutenção: uma conta por vez (alternando), a cada 5 min
setInterval(() => {
  if (!manutencao || Date.now() < manutencao.proximo || reentrando.some(r => r?.teste)) return;
  const contas = [...Array(TOTAL).keys()].filter(j => podeReentrar(j) && estado[j]?.fase !== 'jogo');
  if (!cfg.reentrarAuto || !contas.length) { manutencao = null; pushState(); return; }
  const i = contas[manutencao.testes++ % contas.length];
  manutencao.proximo = Date.now() + MANUT_TESTE;
  if (Date.now() - manutencao.desde > 4 * 3600e3 && !manutencao.avisouDemora) {
    manutencao.avisouDemora = true;
    notificar('O jogo segue recusando a entrada há 4 h', 'Continuo testando a cada 5 min; confira os avisos do jogo');
  }
  appLog(`🔧 testando a entrada com a ${nome(i)}`);
  views[i].webContents.reload();
  setTimeout(() => {
    if (!manutencao || reentrando[i]) return;
    reentrar(i, 'teste da manutenção');
    if (reentrando[i]) reentrando[i].teste = true;
  }, 6000);
}, 30e3);

// Aviso que não é de uma conta só
function notificar(titulo, corpo) {
  appLog(`🔔 ${titulo}${corpo ? ` — ${corpo}` : ''}`);
  avisoBarra(`🔔 ${titulo}`);
  if (cfg.avisos && Notification.isSupported()) {
    const n = new Notification({ title: 'ROMulti', body: corpo ? `${titulo}\n${corpo}` : titulo, silent: false });
    n.on('click', () => { win.show(); win.focus(); });
    n.show();
  }
}

// Automático: no máximo 3 vezes por hora por conta (se o jogo estiver derrubando, não fica num laço)
function reentrarSozinho(i, motivo) {
  if (manutencao) return; // o teste da manutenção cuida da volta
  const agora = Date.now();
  reentradasNaHora[i] = reentradasNaHora[i].filter(t => agora - t < 3600e3);
  if (reentradasNaHora[i].length >= 3) { avisar(i, 'caiu', 'A conta caiu de novo', 'Já entrei 3 vezes nesta hora: confira o que está acontecendo', 30); return; }
  reentradasNaHora[i].push(agora);
  setTimeout(() => reentrar(i, motivo), motivo === 'app aberto' ? 2000 + i * 4000 : 15000);
}

// Grava como a conta entrou (só quando é a pessoa entrando, não o app)
function gravarEntrada(i, campo, valor) {
  if (!valor || cfg.entrada[i][campo] === valor) return;
  cfg.entrada[i][campo] = valor;
  saveCfg();
  appLog(`🔑 ${nome(i)}: aprendi ${campo === 'provedor' ? `que entra pelo ${valor}` : campo === 'google' ? 'a conta do Google' : `o personagem ${valor}`}`);
}

// ---------- 📈 Desempenho por conta ----------
// CPU e memória de cada página (app.getAppMetrics, ligado a cada conta pelo processo dela) e da placa de vídeo
function desempenho() {
  // percentCPUUsage do Electron é a porcentagem do PC inteiro (visto em 27/11/2026: 25% no app = 2 núcleos no Windows).
  // Aqui vira "1 núcleo = 100%", como no Gerenciador de Tarefas por processo.
  const nucleos = require('os').cpus().length || 1;
  const m = new Map(app.getAppMetrics().map(x => [x.pid, x]));
  const de = wc => { try { const x = m.get(wc.getOSProcessId()); return x ? { cpu: Math.round(x.cpu.percentCPUUsage * nucleos), ram: Math.round(x.memory.workingSetSize / 1024) } : null; } catch { return null; } };
  const gpu = [...m.values()].find(x => x.type === 'GPU');
  const total = [...m.values()].reduce((s, x) => ({ cpu: s.cpu + x.cpu.percentCPUUsage, ram: s.ram + x.memory.workingSetSize / 1024 }), { cpu: 0, ram: 0 });
  return {
    contas: views.map(v => de(v.webContents)),
    lives: liveViews.map(v => (v && !v.webContents.isDestroyed() ? de(v.webContents) : null)),
    // privateBytes (só no Windows) é o que o Gerenciador de Tarefas mostra; na placa de vídeo passa do dobro do workingSet
    // (27/11/2026: 3.535 MB contra 1.300 MB), porque guarda as texturas dos mapas de todas as contas.
    gpu: gpu ? { cpu: Math.round(gpu.cpu.percentCPUUsage * nucleos), ram: Math.round(gpu.memory.workingSetSize / 1024),
      priv: gpu.memory.privateBytes ? Math.round(gpu.memory.privateBytes / 1024) : null } : null,
    total: { cpu: Math.round(total.cpu * nucleos), ram: Math.round(total.ram) }
  };
}

// ---------- 🧹 Faxina de memória + 📈 registro do consumo ----------
// Em 27/11/2026, com o app aberto há ~20 h: um único processo de página com 3,3 GB e 1,2 núcleo, o ROMulti com 5,6 GB e
// o PC com 0,5 GB livres de 16 (aí o Windows usa o disco e tudo fica lento). A página do jogo e a da Twitch crescem com
// as horas. Recarregar NÃO derruba o login (a conta volta ao jogo sozinha em 1 a 2 min), então a cada 5 min a página que
// passou do limite é recarregada. A conta que a pessoa está usando só acima de um limite maior.
const LIMITE_CONTA_MB = 1200, LIMITE_CONTA_A_VISTA_MB = 2500, LIMITE_LIVE_MB = 600;
const faxinaFeita = [0, 0, 0, 0];
// CPU também: em 27-28/11/2026 a memória das contas ficou abaixo do limite, mas a CPU de cada conta fora de vista subiu
// devagar de 22% para 74% de um núcleo em 13 h. Com as animações pausadas, uma conta fora de vista fica em 10-15%; acima
// de 40% em 3 medições seguidas (15 min), ela é recarregada também.
const LIMITE_CPU_FORA = 40;
const cpuAlta = [0, 0, 0, 0];
function faxina() {
  let d;
  try { d = desempenho(); } catch { return; }
  const f = x => (x ? `${x.cpu}%/${x.ram}MB` : '-');
  appLog(`📈 consumo: ${d.contas.map((x, i) => `C${i + 1} ${f(x)}${estado[i].economia ? ' eco' : ''}`).join(' · ')} · lives ${d.lives.map(f).join(' ')} · GPU ${f(d.gpu)}${d.gpu?.priv ? ` (${d.gpu.priv}MB privada)` : ''} · total ${d.total.cpu}%/${d.total.ram}MB`);
  const agora = Date.now();
  // A live primeiro: é a mais barata de recarregar (e pode dividir o processo com a conta)
  d.lives.forEach((x, i) => {
    const v = liveViews[i];
    if (x && v && !v.webContents.isDestroyed() && x.ram > LIMITE_LIVE_MB) {
      appLog(`🧹 ${nome(i)}: live com ${x.ram} MB, recarregando`);
      v.__qualidadeConferida = true;
      v.webContents.reload();
    }
  });
  d.contas.forEach((x, i) => {
    if (!x || reentrando[i] || estado[i].fase !== 'jogo') return;
    const usando = i === active && win?.isFocused();
    const limite = usando ? LIMITE_CONTA_A_VISTA_MB : LIMITE_CONTA_MB;
    cpuAlta[i] = !naTela(i) && x.cpu > LIMITE_CPU_FORA ? cpuAlta[i] + 1 : 0;
    const porCpu = cpuAlta[i] >= 3;
    if ((x.ram <= limite && !porCpu) || agora - faxinaFeita[i] < 20 * 60e3) return;
    faxinaFeita[i] = agora; cpuAlta[i] = 0;
    appLog(`🧹 ${nome(i)}: ${porCpu && x.ram <= limite ? `CPU em ${x.cpu}% há 15 min fora de vista` : `página com ${x.ram} MB (limite ${limite})`}, recarregando; o login volta sozinho`);
    avisoBarra(`🧹 ${nome(i)}: liberando memória (volta ao jogo em 1 a 2 min)`);
    views[i].webContents.reload();
  });
}

// ---------- 🛟 Vigias ----------
// Recarrega a conta quando: a página não chega ao jogo em 3 min; o jogo diz que caiu a conexão por 1 min; ou a Auto Caça
// está ligada e a EXP não muda há 10 min (sessão parada). Espera cada vez maior entre recargas (1, 5, 15, 30, 60 min).
const ESPERAS = [1, 5, 15, 30, 60].map(m => m * 60e3);
function recarregar(i, motivo) {
  const v = vigia[i], agora = Date.now();
  // A conta que a pessoa está usando agora não é recarregada (pode estar no meio do login)
  if (i === active && win?.isFocused()) return;
  const espera = ESPERAS[Math.min(v.tentativas, ESPERAS.length - 1)];
  if (agora - v.ultimaRecarga < espera) return;
  v.tentativas++; v.ultimaRecarga = agora;
  v.semConexaoDesde = v.carregandoDesde = v.expParadaDesde = 0;
  appLog(`🛟 ${nome(i)}: recarregando (${motivo}), tentativa ${v.tentativas}`);
  avisoBarra(`🛟 ${nome(i)}: recarregada (${motivo})`);
  const wc = views[i].webContents;
  if (v.tentativas >= 2) wc.session.clearCache().finally(() => wc.reload()); else wc.reload();
}

function avisar(i, chave, titulo, corpo, intervaloMin = 30) {
  const v = vigia[i], agora = Date.now();
  if (agora - (v.avisos[chave] || 0) < intervaloMin * 60e3) return;
  v.avisos[chave] = agora;
  appLog(`🔔 ${nome(i)}: ${titulo}${corpo ? ` — ${corpo}` : ''}`);
  avisoBarra(`🔔 ${nome(i)}: ${titulo}`);
  if (cfg.avisos && Notification.isSupported()) {
    const n = new Notification({ title: `ROMulti · ${nome(i)}`, body: corpo ? `${titulo}\n${corpo}` : titulo, silent: false });
    n.on('click', () => { win.show(); win.focus(); select(i); });
    n.show();
  }
}

// O jogo NÃO guarda o login (conferido em 26/11/2026: nada no armazenamento sobrevive a uma recarga). Recarregar uma
// conta que está jogando a manda de volta para a tela de entrada, com a verificação da Cloudflare. Por isso a vigia só
// RECARREGA a conta que ainda não chegou ao jogo e ficou presa no carregamento; para a conta que estava jogando e caiu,
// perdeu a conexão ou ficou parada, ela AVISA.
function vigiar(i) {
  const e = estado[i], v = vigia[i], agora = Date.now();
  if (e.sono === 'cidade') acordar(i, v, agora);
  else if (e.sono === 'escolhido' && !v.avisouSonoEscolhido) { v.avisouSonoEscolhido = true; appLog(`😴 ${nome(i)}: dormindo por escolha (o app não acorda)`); }
  if (e.sono !== 'escolhido') v.avisouSonoEscolhido = false;
  if (e.fase === 'jogo') {
    v.estavaNoJogo = true;
    v.carregandoDesde = 0;
    if (e.morto) {
      avisar(i, 'morte', 'Personagem morreu', e.mapa ? `Em ${e.mapa}` : '', 10);
      if (!v.morreuEm) { v.morreuEm = agora; v.mapaDaMorte = e.mapa || ''; v.tentativasLider = 0; v.vivoDesde = 0; }
    } else if (v.morreuEm) voltarAoLider(i, e, v, agora);
    if (e.peso && e.pesoMax && e.peso / e.pesoMax >= 0.9) {
      avisar(i, 'peso', `Peso em ${Math.round(e.peso / e.pesoMax * 100)}%`, `${e.peso} / ${e.pesoMax}: o Bot para de coletar perto do limite`, 60);
    }
    if (e.votoLiberado && !cfg.votoIgnorar?.[i]) { if (cfg.votoAuto) votarSozinho(i); else avisar(i, 'voto', 'Voto liberado', 'Clique em 🗳 na aba desta conta para votar', 6 * 60); }
    if (!cfg.vigias) return;
    // Na Economia de energia o jogo congela o painel de status (EXP, ping e a marca "conectado" param de atualizar; visto em
    // 26/11/2026: Conta 4 "sem conexão" e Contas 2 e 3 "EXP parada" caçando normalmente). Aí o sinal de vida é a Análise de
    // Caça, que segue contando: os abates e a hora do último evento.
    const congelado = !!e.economia;
    if (e.conectado === false && !congelado) {
      v.semConexaoDesde ||= agora;
      if (agora - v.semConexaoDesde > 60e3) avisar(i, 'conexao', 'Sem conexão há 1 min', 'Se não voltar sozinha, recarregue a conta (F5)', 15);
    } else v.semConexaoDesde = 0;
    // Sessão parada: Auto Caça ligada e nada muda por 10 min (EXP; ou, na economia, abates e último evento da caçada)
    const exp = congelado ? `${e.caca?.abates}|${e.caca?.ultimo}` : `${e.baseNivel}|${e.basePct}|${e.classeNivel}|${e.classePct}`;
    if (e.autoCaca && (congelado ? e.caca : e.basePct != null)) {
      if (exp !== v.ultimaExp) { v.ultimaExp = exp; v.expParadaDesde = agora; }
      else if (v.expParadaDesde && agora - v.expParadaDesde > 10 * 60e3) avisar(i, 'parada', 'Auto Caça ligada e a EXP parada há 10 min', 'Veja se o Bot travou', 30);
    } else { v.ultimaExp = exp; v.expParadaDesde = 0; }
    if (v.tentativas && agora - v.ultimaRecarga > 30 * 60e3) v.tentativas = 0;
    return;
  }
  if (reentrando[i]) return; // o 🔑 está cuidando dela
  // Estava jogando e voltou para a entrada ou para a escolha de personagem: caiu
  const naEntrada = e.fase === 'entrada' || e.fase === 'personagens';
  if (v.estavaNoJogo && naEntrada) {
    v.estavaNoJogo = false;
    if (liveViews[i]) fecharLive(i);
    if (cfg.reentrarAuto && podeReentrar(i)) reentrarSozinho(i, 'caiu');
    else avisar(i, 'caiu', 'A conta saiu do jogo', podeReentrar(i) ? 'Clique em 🔑 na aba dela para entrar de novo' : 'Ela voltou para a tela de entrada: é preciso entrar de novo', 5);
  } else if (naEntrada && !v.viuEntrada) {
    // Primeira vez na entrada desde que o app abriu: com o 🔑 automático, já entra
    v.viuEntrada = true;
    if (cfg.reentrarAuto && podeReentrar(i)) reentrarSozinho(i, 'app aberto');
  }
  if (!cfg.vigias) return;
  if (e.fase === 'carregando' || e.fase === 'erro') {
    v.carregandoDesde ||= agora;
    if (agora - v.carregandoDesde > 3 * 60e3 && !manutencao) recarregar(i, 'presa no carregamento');
  } else v.carregandoDesde = v.semConexaoDesde = v.expParadaDesde = 0;
}

// ---------- 😴 Auto acordar ----------
// Depois de 30 min parado na cidade (por exemplo, morreu e não deu para voltar à hunt), o jogo põe o personagem para
// dormir numa tela preta "VOCÊ FOI DORMIR" com o botão "Acordar agora" (visto em 28/11/2026). O app clica nele. No
// máximo 1 vez por minuto; se acordar 4 vezes na mesma hora, avisa (está parado na cidade e voltando a dormir).
async function acordar(i, v, agora) {
  if (!cfg.autoAcordar || v.acordando || agora - (v.ultimoAcordar || 0) < 60e3) return;
  v.acordando = true; v.ultimoAcordar = agora;
  let r = null;
  try { r = await views[i].webContents.executeJavaScript(ACORDAR, true); } catch (err) { r = { ok: false, motivo: err.message }; }
  v.acordando = false;
  if (!r?.ok) { appLog(`😴 ${nome(i)}: não deu para acordar (${r?.motivo || '?'})`); return; }
  if (r.ja) return;
  v.acordadas = (v.acordadas || []).filter(t => agora - t < 3600e3).concat(agora);
  appLog(`😴 ${nome(i)}: o jogo pôs para dormir (30 min parado na cidade); acordei`);
  avisoBarra(`😴 ${nome(i)}: acordado`);
  if (v.acordadas.length >= 4) avisar(i, 'sono', 'O personagem está parado na cidade', 'O jogo pôs para dormir 4 vezes nesta hora: leve-o de volta para a hunt', 60);
}

// ---------- 🌀 Voltar à hunt depois de morrer ----------
// Morreu: o jogo leva o personagem para a cidade sozinho (a janela "Você morreu" conta 8 s). De volta na cidade, o app
// clica no "Teleportar até o líder" do painel de grupo do jogo, como a pessoa faria. Quem é o líder, está sem grupo ou
// tem o líder offline não é teleportado (o último vira aviso). Até 3 tentativas, 20 s entre elas; desiste 10 min
// depois da morte. O "Reviver" (que pode custar item) nunca é clicado.
const irAoLiderOcupado = [false, false, false, false];
async function voltarAoLider(i, e, v, agora) {
  if (!cfg.voltarAoLider || irAoLiderOcupado[i]) return;
  if (agora - v.morreuEm > 10 * 60e3) { v.morreuEm = 0; return; }
  v.vivoDesde ||= agora;
  if (agora - v.vivoDesde < 5e3) return; // deixa o mapa da cidade terminar de carregar
  if (v.ultimaTentativaLider && agora - v.ultimaTentativaLider < 20e3) return;
  irAoLiderOcupado[i] = true;
  v.ultimaTentativaLider = agora;
  v.tentativasLider = (v.tentativasLider || 0) + 1;
  let r = null;
  try { r = await views[i].webContents.executeJavaScript(IR_AO_LIDER, true); } catch (err) { r = { erro: err.message }; }
  irAoLiderOcupado[i] = false;
  const fim = () => { v.morreuEm = 0; v.ultimaTentativaLider = 0; };
  if (r?.ok) {
    appLog(`🌀 ${nome(i)}: teleportou até o líder${r.lider ? ` (${r.lider})` : ''} depois de morrer em ${v.mapaDaMorte || '?'}${r.recado ? ` — ${r.recado}` : ''}`);
    avisoBarra(`🌀 ${nome(i)}: de volta à hunt pelo líder do grupo`);
    return fim();
  }
  if (r?.erro === 'sem-botao') { appLog(`🌀 ${nome(i)}: sem "Teleportar até o líder" (sem grupo ou é o líder)`); return fim(); }
  if (r?.erro === 'desabilitado') { avisar(i, 'lider', 'Não deu para voltar à hunt', r.motivo || 'O líder do grupo está offline', 10); return fim(); }
  appLog(`🌀 ${nome(i)}: tentativa ${v.tentativasLider} de ir ao líder falhou (${r?.recado || r?.erro || '?'})`);
  // O jogo só teleporta até o líder que está num mapa de caça (da lista do "Caçar") ou na cidade. Em 27/11/2026, com o
  // líder no Túnel Submarino (5): "o líder está num mapa que não é de caça nem a cidade". Tentar de novo não muda nada.
  const semJeito = /não é de caça|nem a cidade/i.test(r?.recado || '');
  if (semJeito || v.tentativasLider >= 3) { avisar(i, 'lider', 'Não deu para voltar à hunt', r?.recado || 'O teleporte até o líder falhou 3 vezes', 10); fim(); }
}

// ---------- 📺 Lives (Assista e ganhe) ----------
// O jogo conta os Streaming Coins enquanto a conta "assiste" uma live da lista dele (o próprio jogo manda o sinal a cada
// minuto) e exige a Twitch vinculada. O app faz o que a pessoa faria: clica em "Assistir" na janela do jogo e deixa a
// live aberta, sem som e na menor qualidade, na sessão da conta. Para quando o jogo diz que a meta do dia acabou.
const isTwitchHost = host => /(^|\.)twitch\.tv$/.test(host);

// A página da Twitch carrega ~20 iframes de anúncio e rastreamento de outros sites (rubiconproject, amazon-adsystem,
// openx, sonobi...), cada um num processo de ~55 MB: quase 1 GB numa live sem som, fora da tela (medido em 27/11/2026).
// Na live, os iframes de outros sites não carregam; o player e o vídeo são da própria Twitch e seguem. Vale só para as
// páginas de live (pelo id delas); o jogo, na mesma sessão, não é tocado.
const idsDasLives = new Set();
const hostDaTwitch = host => /(^|\.)(twitch\.tv|ttvnw\.net|jtvnw\.net|twitchcdn\.net|twitchsvc\.net)$/.test(host);
function bloquearIframesDeFora(ses) {
  if (ses.__romIframes) return;
  ses.__romIframes = true;
  ses.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (d, cb) => {
    if (d.resourceType === 'subFrame' && idsDasLives.has(d.webContentsId)) {
      let host = ''; try { host = new URL(d.url).hostname; } catch {}
      if (!hostDaTwitch(host)) return cb({ cancel: true });
    }
    cb({});
  });
}

function abrirLive(i, url) {
  let login = '';
  try {
    const u = new URL(url);
    if (!isTwitchHost(u.hostname)) return false;
    login = u.pathname.split('/').filter(Boolean)[0] || '';
  } catch { return false; }
  if (!/^[a-z0-9_]{3,25}$/i.test(login)) return false;
  login = login.toLowerCase();
  const atual = liveViews[i];
  if (atual && atual.__login === login && !atual.webContents.isDestroyed()) return true;
  fecharLive(i);
  const part = `persist:conta${i + 1}`;
  const v = new WebContentsView({ webPreferences: { partition: part, backgroundThrottling: false, spellcheck: false, contextIsolation: true, sandbox: true } });
  v.__login = login;
  v.setBackgroundColor('#0e0e10');
  const wc = v.webContents;
  bloquearIframesDeFora(wc.session);
  const idLive = wc.id;
  idsDasLives.add(idLive);
  wc.once('destroyed', () => idsDasLives.delete(idLive));
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('render-process-gone', () => setTimeout(() => { if (!wc.isDestroyed()) wc.reload(); }, 5000));
  wc.on('dom-ready', () => {
    // A menor qualidade: o player lê isto ao iniciar. Na 1ª vez desta sessão ele já começou antes da gravação (visto em
    // 26/11/2026: 720p): se em 30 s o vídeo estiver acima de 160p, recarrega uma vez, já com a preferência salva.
    wc.executeJavaScript(`localStorage.setItem('video-quality', '{"default":"160p30"}')`).catch(() => {});
    wc.executeJavaScript(`window.__romFpsLimite = 5; ${FPS_SCRIPT}`).catch(() => {});
    if (!v.__qualidadeConferida) setTimeout(() => {
      if (wc.isDestroyed() || v.__qualidadeConferida) return;
      v.__qualidadeConferida = true;
      wc.executeJavaScript(`(document.querySelector('video') || {}).videoHeight || 0`).then(h => {
        if (h > 200) { appLog(`📺 ${nome(i)}: live em ${h}p, recarregando para pegar 160p`); wc.reload(); }
      }).catch(() => {});
    }, 30000);
  });
  wc.loadURL(`https://www.twitch.tv/${login}`);
  win.contentView.addChildView(v);
  liveViews[i] = v;
  layout();
  appLog(`📺 ${nome(i)}: live aberta (${login})`);
  pushState();
  return true;
}

function fecharLive(i) {
  const v = liveViews[i];
  if (!v) return;
  liveViews[i] = null;
  try { win.contentView.removeChildView(v); } catch {}
  try { if (!v.webContents.isDestroyed()) v.webContents.close(); } catch {}
  appLog(`📺 ${nome(i)}: live fechada`);
  pushState();
}

const liveTentou = [0, 0, 0, 0];   // último clique em "Assistir"
const liveLeu = [0, 0, 0, 0];      // última vez que abriu a janela da live só para ler minutos e vínculo
// A janela do jogo abre por cima do mapa por ~2 s: na conta que a pessoa está usando, só quando ela pede (botão 📺)
const podeMexer = i => !(i === active && win?.isFocused());

async function cuidarDaLive(i, pedido = false) {
  const e = estado[i];
  if (!cfg.lives.auto[i] || e.fase !== 'jogo') return;
  const l = e.live || {};
  const wc = views[i].webContents;

  if (l.metaBatida) {
    if (liveViews[i]) { fecharLive(i); avisoBarra(`📺 ${nome(i)}: meta de hoje da live completa`); }
    return;
  }
  // O jogo já está assistindo (inclusive depois de recarregar, ele retoma sozinho): só garante a live aberta no app
  if (l.canalDoJogo && !l.pausado) {
    if (liveViews[i]?.__login !== l.canalDoJogo) abrirLive(i, `https://www.twitch.tv/${l.canalDoJogo}`);
    // Lê minutos e meta a cada 15 min
    if (Date.now() - liveLeu[i] > 15 * 60e3 && (pedido || podeMexer(i))) {
      liveLeu[i] = Date.now();
      const r = await wc.executeJavaScript(ASSISTIR_LIVE('', true), true).catch(() => null);
      if (r?.live) e.live = { ...l, ...r.live };
    }
    return;
  }
  if (!pedido && (!podeMexer(i) || Date.now() - liveTentou[i] < 3 * 60e3)) return;
  liveTentou[i] = liveLeu[i] = Date.now();
  // Abre a janela do jogo e clica em "Assistir" na live com mais espectadores (pulando a que saiu do ar). O jogo abre a
  // Twitch por window.open, e o setWindowOpenHandler da conta abre a live fora da tela.
  const r = await wc.executeJavaScript(ASSISTIR_LIVE(l.pausado ? l.canalDoJogo : ''), true).catch(err => ({ ok: false, motivo: String(err?.message || err) }));
  if (r?.live) e.live = { ...l, ...r.live };
  if (r?.ok) { appLog(`📺 ${nome(i)}: cliquei em Assistir (${r.canal})`); avisoBarra(`📺 ${nome(i)}: assistindo ${r.canal}`); return; }
  appLog(`📺 ${nome(i)}: não deu para assistir: ${r?.motivo || '?'}`);
  if (r?.motivo === 'twitch-nao-vinculada') {
    cfg.lives.auto[i] = false; saveCfg(); fecharLive(i);
    avisar(i, 'twitch', 'Vincule a Twitch no jogo', 'No jogo: Assista e ganhe → Conectar Twitch. Depois ligue o 📺 desta conta de novo.', 1);
  } else if (r?.motivo === 'meta-batida') {
    fecharLive(i);
  } else if (pedido) avisoBarra(`📺 ${nome(i)}: ${r?.motivo === 'nenhuma-live-no-ar' ? 'nenhuma live no ar agora' : `não deu (${r?.motivo || '?'})`}`);
}

// ---------- 🗳 Voto ----------
// O voto acontece no site de cada plataforma, com o login dela. O 🗳 abre a janela de voto do jogo na conta e clica em
// "Votar" na plataforma liberada; a página da plataforma abre numa janela do app com a sessão desta conta. O clique
// final de votar, lá na plataforma, é da pessoa.
const votoWins = [null, null, null, null];
const votoUltimo = [{}, {}, {}, {}];
function abrirJanelaDeVoto(i, url) {
  // O jogo tenta abrir pela página e, se ela "não abrir", pelo quadro: o mesmo endereço chega 2 vezes seguidas
  if (votoUltimo[i].url === url && Date.now() - votoUltimo[i].em < 5000) return;
  votoUltimo[i] = { url, em: Date.now() };
  const auto = Date.now() - votoAutoEm[i] < 60e3; // aberto pelo voto automático: janela escondida e clique sozinho
  const part = `persist:conta${i + 1}`;
  let w = votoWins[i];
  if (!w || w.isDestroyed()) {
    w = votoWins[i] = new BrowserWindow({
      width: 1000, height: 780, autoHideMenuBar: true, title: `Voto · ${nome(i)}`, show: !auto,
      webPreferences: { partition: part, contextIsolation: true, sandbox: true, backgroundThrottling: false }
    });
    w.webContents.setWindowOpenHandler(({ url: u }) => {
      // Login da plataforma (Google, Discord...) abre em pop-up na mesma sessão
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, webPreferences: { partition: part } } };
    });
    w.on('page-title-updated', ev => ev.preventDefault());
  }
  w.loadURL(url);
  if (!auto) { w.show(); w.focus(); }
  const host = new URL(url).hostname;
  appLog(`🗳 ${nome(i)}: janela de voto aberta (${host}${auto ? ', automático' : ''})`);
  if (auto) w.webContents.once('did-finish-load', () => confirmarVoto(i, w, host).catch(err => appLog(`🗳 ${nome(i)}: erro no voto automático: ${err.message}`)));
}

// ---------- 🗳 Voto automático ----------
// Quando o jogo marca o voto liberado, o app faz o que a pessoa faria: abre a janela de voto do jogo (sem trocar a aba
// que está na tela), clica em "Votar" na plataforma liberada e, na página dela (janela escondida, com o login da
// plataforma guardado na sessão da conta), clica em votar. Testado em 29/11/2026 no IdleRank: "VOTO CONFIRMADO".
// O site conta o voto pelo login DELE, não pela conta do jogo: se ele disser "Volte em 12h", a plataforma fica de lado
// esse tempo nesta conta. Login pedido ou captcha: a janela aparece e a pessoa resolve (o app nunca entra nem resolve).
const votoAutoEm = [0, 0, 0, 0];
const votoEspera = [{}, {}, {}, {}]; // plataforma -> até quando não tentar
const platDoHost = host => (/topidle|top-idle/i.test(host) ? 'topidle' : /idlerank/i.test(host) ? 'idlerank' : host);
function horasDe(t) {
  const h = /(\d+)\s*h/i.exec(t), m = /(\d+)\s*min/i.exec(t);
  const ms = (h ? Number(h[1]) * 3600e3 : 0) + (m ? Number(m[1]) * 60e3 : 0);
  return ms || 12 * 3600e3;
}
async function votarSozinho(i) {
  const agora = Date.now();
  if (reentrando[i] || agora - votoAutoEm[i] < 15 * 60e3) return; // no máximo 1 tentativa a cada 15 min por conta
  const pular = Object.entries(votoEspera[i]).filter(([, ate]) => ate > agora).map(([p]) => p);
  votoAutoEm[i] = agora;
  votoClicado[i] = agora;
  const r = await views[i].webContents.executeJavaScript(ABRIR_VOTO(pular, true), true).catch(err => ({ ok: false, motivo: String(err?.message || err) }));
  if (r?.ok) appLog(`🗳 ${nome(i)}: voto automático, cliquei em Votar (${r.plataforma})`);
  else { votoClicado[i] = 0; if (r?.motivo !== 'nada-liberado') appLog(`🗳 ${nome(i)}: voto automático não abriu (${r?.motivo || '?'})`); }
}
async function confirmarVoto(i, w, host) {
  const plat = platDoHost(host);
  const r = await w.webContents.executeJavaScript(CONFIRMAR_VOTO, true).catch(err => ({ r: 'erro', texto: err.message }));
  const fecha = () => setTimeout(() => { if (!w.isDestroyed() && !w.isVisible()) w.close(); }, 3000);
  if (r?.r === 'confirmado') {
    appLog(`🗳 ${nome(i)}: voto confirmado no ${plat}`);
    avisoBarra(`🗳 ${nome(i)}: voto confirmado (${plat})`);
    votoAutoEm[i] = Date.now() - 14 * 60e3; // a outra plataforma pode estar liberada: tenta de novo em ~1 min
    return fecha();
  }
  if (r?.r === 'aguardar') {
    const ms = horasDe(r.texto || '');
    votoEspera[i][plat] = Date.now() + ms;
    appLog(`🗳 ${nome(i)}: ${plat} diz "${r.texto}" (o login do site já votou); tento de novo em ${Math.round(ms / 3600e3 * 10) / 10} h`);
    votoAutoEm[i] = Date.now() - 14 * 60e3;
    return fecha();
  }
  if (r?.r === 'captcha' || r?.r === 'login') {
    votoEspera[i][plat] = Date.now() + 3600e3;
    if (!w.isDestroyed()) { w.show(); w.focus(); }
    avisar(i, 'voto-' + plat, r.r === 'captcha' ? `Voto no ${plat}: o site pediu verificação` : `Voto no ${plat}: entre no site uma vez`,
      r.r === 'captcha' ? 'A janela do voto está aberta: confirme você' : 'A janela do voto está aberta: entre com a sua conta do site e vote; depois o app vota sozinho', 60);
    return;
  }
  votoEspera[i][plat] = Date.now() + 3600e3;
  appLog(`🗳 ${nome(i)}: voto automático no ${plat} sem resposta clara (${r?.r}: ${(r?.texto || '').slice(0, 120)}); tento de novo em 1 h`);
  fecha();
}

// O endereço da plataforma vem do servidor do jogo: qualquer página de fora que o jogo abrir logo depois do clique em
// "Votar" é a do voto
const votoClicado = [0, 0, 0, 0];
async function votar(i) {
  select(i);
  votoClicado[i] = Date.now();
  const r = await views[i].webContents.executeJavaScript(ABRIR_VOTO(), true).catch(err => ({ ok: false, motivo: String(err?.message || err) }));
  if (r?.ok) appLog(`🗳 ${nome(i)}: cliquei em Votar (${r.plataforma})`);
  else { votoClicado[i] = 0; avisoBarra(`🗳 ${nome(i)}: ${r?.motivo === 'nada-liberado' ? 'nenhum voto liberado agora' : `não abriu (${r?.motivo || '?'})`}`); }
}

// ---------- Contas ----------
function createGameView(i) {
  const part = `persist:conta${i + 1}`;
  const ses = session.fromPartition(part);
  // O user agent fica o padrão do Electron (no PokeMulti, disfarçado de Chrome, o Turnstile da Cloudflare falhava)
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(['clipboard-sanitized-write', 'fullscreen'].includes(perm)));

  const v = new WebContentsView({ webPreferences: { partition: part, backgroundThrottling: false, spellcheck: false, contextIsolation: true, sandbox: true } });
  v.setBackgroundColor('#111111');
  const wc = v.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    try {
      const host = new URL(url).hostname;
      // "Assistir" no Assista e ganhe: a live abre fora da tela, nesta sessão
      if (isTwitchHost(host) && !/^(id|passport)\./.test(host) && abrirLive(i, url)) return { action: 'deny' };
      // "Votar": a página da plataforma abre na janela de voto desta conta
      const doJogo = /roclassicidle\.com\.br$/.test(host);
      if (/topidle|idlerank|idlehub|top-idle/i.test(host) || (!doJogo && Date.now() - votoClicado[i] < 20e3)) {
        votoClicado[i] = 0; abrirJanelaDeVoto(i, url); return { action: 'deny' };
      }
      // Login e vínculos (Google, Discord, Twitch) abrem em pop-up na mesma sessão
      if (/roclassicidle\.com\.br$|accounts\.google\.com$|google\.com$|discord\.com$|twitch\.tv$/.test(host)) {
        return { action: 'allow', overrideBrowserWindowOptions: { width: 560, height: 760, autoHideMenuBar: true, webPreferences: { partition: part } } };
      }
    } catch {}
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // 🔑 Aprende por onde a pessoa entra (o botão do jogo leva a página a /social/<provedor>/iniciar) e, no Google, qual
  // conta ela escolhe. Durante o "entrar de novo", cada página do provedor que termina de carregar dá o próximo passo.
  wc.on('did-start-navigation', (ev, url, _noLugar, principal) => {
    const u = ev?.url ?? url, main = ev?.isMainFrame ?? principal;
    if (!main || reentrando[i]) return;
    const m = /\/social\/(google|discord)\/iniciar/.exec(u || '');
    if (m) gravarEntrada(i, 'provedor', m[1]);
  });
  wc.on('did-finish-load', () => {
    let host = ''; try { host = new URL(wc.getURL()).hostname; } catch {}
    if (reentrando[i]) { setTimeout(() => passoDaReentrada(i).catch(() => {}), 1200); return; }
    if (/(^|\.)google\.com$/.test(host)) wc.executeJavaScript(GRAVAR_CONTA_GOOGLE).catch(() => {});
  });
  wc.on('console-message', (ev, _nivel, mensagem) => {
    const msg = String(ev?.message ?? mensagem ?? '');
    if (msg.startsWith('ROMULTI_CONTA_GOOGLE:')) gravarEntrada(i, 'google', msg.slice(21).trim().slice(0, 120));
  });

  // O quadro do jogo pede "sair do site?" (onbeforeunload); no Electron isso cancela a recarga em silêncio. A recarga
  // pedida pelo app (F5, ⟳, vigia) segue sempre. Recarregar não derruba o login (conferido em 26/11/2026: a conta volta
  // sozinha ao jogo em 1 a 2 min); só fechar o app derruba.
  wc.on('will-prevent-unload', ev => ev.preventDefault());

  wc.on('render-process-gone', () => setTimeout(() => { if (!wc.isDestroyed()) wc.reload(); }, 3000));
  wc.on('unresponsive', () => setTimeout(() => { if (!wc.isDestroyed()) wc.reload(); }, 20000));
  ['did-start-loading', 'did-stop-loading'].forEach(ev => wc.on(ev, pushState));
  wc.on('dom-ready', () => { applyFps(wc, i); aplicarMovimento(wc); });
  wc.on('before-input-event', (e, input) => handleKeys(e, input));
  wc.loadURL(GAME_URL);
  win.contentView.addChildView(v);
  return v;
}

function select(i) {
  if (i < 0 || i >= TOTAL) return;
  active = i;
  cfg.active = i;
  saveCfg();
  applyVisibility();
}

function handleKeys(e, input) {
  if (input.type !== 'keyDown') return;
  if (input.control && /^[1-4]$/.test(input.key)) { select(Number(input.key) - 1); e.preventDefault(); }
  else if (input.control && input.key === 'Tab') { select((active + (input.shift ? TOTAL - 1 : 1)) % TOTAL); e.preventDefault(); }
  else if (input.key === 'F5') { views[active].webContents.reload(); e.preventDefault(); }
  else if (input.key === 'F12') { views[active].webContents.toggleDevTools(); e.preventDefault(); }
}

// ---------- Barra ----------
let avisoTxt = '', avisoAte = 0;
function avisoBarra(txt) { avisoTxt = txt; avisoAte = Date.now() + 12000; pushState(); }

function pushState() {
  if (!bar || bar.webContents.isDestroyed()) return;
  bar.webContents.send('state', {
    active, names: cfg.names, grid: cfg.grid, ultra: cfg.ultra, muteHidden: cfg.muteHidden,
    vigias: cfg.vigias, avisos: cfg.avisos, fpsVista: cfg.fpsVista,
    livesAuto: cfg.lives.auto,
    reentrarAuto: cfg.reentrarAuto, voltarAoLider: cfg.voltarAoLider, autoAcordar: cfg.autoAcordar, votoAuto: cfg.votoAuto, votoIgnorar: cfg.votoIgnorar,
    reentrando: reentrando.map(Boolean),
    entrada: cfg.entrada.map(x => ({ provedor: x.provedor || '', personagem: x.personagem || '', temGoogle: !!x.google })),
    liveAberta: liveViews.map(v => v?.__login || ''),
    loading: views.map(v => !v.webContents.isDestroyed() && v.webContents.isLoading()),
    estado,
    aviso: Date.now() < avisoAte ? avisoTxt : '',
    atualizacao: atualizador ? atualizador.estado() : {},
    versao: app.getVersion()
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: cfg.bounds.width, height: cfg.bounds.height, minWidth: 700, minHeight: 450,
    title: 'ROMulti', backgroundColor: '#111111', autoHideMenuBar: true,
    webPreferences: { backgroundThrottling: false }
  });
  Menu.setApplicationMenu(null);

  bar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true } });
  bar.webContents.loadFile(path.join(__dirname, 'toolbar.html'));
  bar.webContents.on('before-input-event', (e, input) => handleKeys(e, input));
  bar.webContents.on('did-finish-load', pushState);
  win.contentView.addChildView(bar);

  for (let i = 0; i < TOTAL; i++) views.push(createGameView(i));
  active = Math.min(Math.max(cfg.active || 0, 0), TOTAL - 1);
  applyVisibility();

  win.on('resize', layout);
  // Foco: a conta à vista volta ao limite normal; sem foco, cai para FPS_SEM_FOCO (ver fpsFor)
  const fpsDoFoco = () => views.forEach((v, i) => applyFps(v.webContents, i));
  win.on('focus', fpsDoFoco);
  win.on('blur', fpsDoFoco);
  win.on('close', () => {
    appLog('janela principal fechando');
    flushAll();
    hunts?.gravar();
    for (const w of [painelWin, radarWin, ...votoWins]) { try { if (w && !w.isDestroyed()) w.destroy(); } catch {} }
    const [width, height] = win.getSize();
    cfg.bounds = { width, height };
    saveCfg();
    // Fecha as páginas já, para a conexão de cada conta cair na hora (reabrir logo não esbarra em "já conectado")
    for (const v of [...views, ...liveViews.filter(Boolean)]) { try { if (!v.webContents.isDestroyed()) v.webContents.close(); } catch {} }
  });

  setInterval(flushAll, 30000);
  setInterval(faxina, 5 * 60e3);
  setTimeout(function laco() { cicloSonda().finally(() => setTimeout(laco, 10000)); }, 15000);
  setInterval(() => { if (avisoAte && Date.now() > avisoAte) { avisoAte = 0; pushState(); } }, 3000);
}

function flushAll() {
  for (let i = 0; i < TOTAL; i++) { try { session.fromPartition(`persist:conta${i + 1}`).flushStorageData(); } catch {} }
}

// ---------- IPC da barra ----------
ipcMain.on('select', (_e, i) => select(Number(i)));
ipcMain.on('reload', (_e, i) => views[i ?? active]?.webContents.reload());
ipcMain.on('reloadAll', () => views.forEach(v => v.webContents.reload()));
ipcMain.on('rename', (_e, { i, name }) => {
  if (typeof name === 'string' && name.trim()) { cfg.names[i] = name.trim().slice(0, 24); saveCfg(); pushState(); }
});
ipcMain.on('toggle', (_e, key) => {
  if (!['grid', 'ultra', 'muteHidden', 'vigias', 'avisos', 'voltarAoLider', 'autoAcordar', 'votoAuto'].includes(key)) return;
  cfg[key] = !cfg[key]; saveCfg();
  if (key === 'ultra') { views.forEach(v => aplicarMovimento(v.webContents)); if (!cfg.ultra) restaurarPerfis().catch(() => {}); }
  applyVisibility(false);
});
ipcMain.on('fps', () => {
  const ordem = [30, 20, 15, 60, 0];
  cfg.fpsVista = ordem[(ordem.indexOf(cfg.fpsVista) + 1) % ordem.length];
  saveCfg(); applyVisibility(false);
  avisoBarra(`🎞 Conta à vista: ${cfg.fpsVista ? `${cfg.fpsVista} quadros/s` : 'sem limite'}`);
});
ipcMain.on('live', (_e, i) => {
  i = Number(i);
  cfg.lives.auto[i] = !cfg.lives.auto[i]; saveCfg();
  liveTentou[i] = 0;
  if (!cfg.lives.auto[i]) fecharLive(i);
  else { avisoBarra(`📺 ${nome(i)}: procurando live…`); cuidarDaLive(i, true).catch(() => {}).finally(pushState); }
  pushState();
});
ipcMain.on('votar', (_e, i) => votar(Number(i)));
ipcMain.on('votoIgnorar', (_e, i) => {
  i = Number(i); if (!(i >= 0 && i < TOTAL)) return;
  cfg.votoIgnorar = cfg.votoIgnorar || [false, false, false, false];
  cfg.votoIgnorar[i] = !cfg.votoIgnorar[i]; saveCfg(); pushState();
  avisoBarra(cfg.votoIgnorar[i] ? `🗳 ${nome(i)}: fora do voto (sem votar sozinho e sem aviso)` : `🗳 ${nome(i)}: de volta ao voto`);
});
ipcMain.on('reentrar', (_e, i) => reentrar(Number(i)));
ipcMain.on('reentrarAuto', () => {
  cfg.reentrarAuto = !cfg.reentrarAuto; saveCfg(); pushState();
  avisoBarra(cfg.reentrarAuto ? '🔑 Entrar sozinho: ligado (ao abrir o app e quando uma conta cair)' : '🔑 Entrar sozinho: desligado');
  if (cfg.reentrarAuto) for (let i = 0; i < TOTAL; i++) if ((estado[i].fase === 'entrada' || estado[i].fase === 'personagens') && podeReentrar(i)) reentrarSozinho(i, 'app aberto');
});
ipcMain.on('pastaDados', () => shell.openPath(app.getPath('userData')));
ipcMain.on('painel:abrir', () => abrirPainel());
ipcMain.on('painel:filtro', (_e, p) => { painelFiltro = typeof p === 'string' ? p.slice(0, 40) : ''; enviarPainel(); });
ipcMain.on('painel:ir', (_e, i) => { select(Number(i)); win.show(); win.focus(); });
ipcMain.on('radar:abrir', () => abrirRadar());
// 💜 Doação (o app é grátis): janela com o endereço da carteira e o QR
let doacaoWin = null;
ipcMain.on('doacao:abrir', () => {
  if (doacaoWin && !doacaoWin.isDestroyed()) return doacaoWin.focus();
  doacaoWin = janelaFerramenta('doacao.html', 'Apoiar o ROMulti', 520, 620, () => {});
  doacaoWin.setMinimumSize(460, 600);
  doacaoWin.on('closed', () => { doacaoWin = null; });
});
ipcMain.on('copiar', (_e, t) => { if (typeof t === 'string' && t.length < 200) require('electron').clipboard.writeText(t); });
ipcMain.on('atualizar', () => atualizador?.pedirAgora(win));
ipcMain.on('radar:opcoes', (_e, novo) => mercado.salvarOpcoes(novo));
ipcMain.on('radar:agora', () => mercado.ciclo());
ipcMain.on('radar:item', (_e, id) => {
  // Abre o item no Mercado do jogo? O jogo não expõe isso de fora; por ora, copia o nome para colar na busca dele.
  const n = mercado.nomeDe(Number(id));
  require('electron').clipboard.writeText(n);
  avisoBarra(`📡 "${n}" copiado: cole na busca do Mercado do jogo`);
});

app.whenReady().then(() => {
  loadCfg();
  appLog(`abrindo ROMulti ${app.getVersion()}`);
  const pasta = app.getPath('userData');
  mercado = Mercado.criar({ pastaDados: pasta, log: appLog, avisar: (t, c) => avisoGeral(t, c, abrirRadar), aoMudar: () => { enviarRadar(); enviarPainel(); } });
  hunts = Hunts.criar({ pastaDados: pasta, precoDe: id => mercado.precoDe(id) });
  createWindow();
  mercado.ligar();
  atualizador = Atualizar.criar({ log: appLog, aoMudar: st => { pushState(); if (st.pronta) avisoBarra(`⬆ Versão ${st.versao} baixada: entra quando o app fechar (ou clique em ⬆)`); } });
  atualizador.ligar();
});
app.on('before-quit', () => { flushAll(); hunts?.gravar(); atualizador?.aplicar(false); });
app.on('window-all-closed', () => app.quit());

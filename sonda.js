// Scripts que rodam na página do jogo (pela executeJavaScript do Electron).
// O jogo roda num quadro (quadro.html, mesmo domínio) e cada janela dele fica num Shadow DOM com id próprio
// (BasicInfoIdle, BotMenu, VotoIdle, LiveIdle...). A tela de entrada é a janela WinLoginV2 e a de personagens, CharSelectV4.
// Conferido no jogo em 26/11/2026. Se o jogo mudar as classes, cada leitura falha sozinha e fica de fora.
const BASE = `
  // O quadro do jogo é o iframe de quadro.html: a página pode ter outros (a verificação da Cloudflare cria um vazio antes)
  const quadro = document.querySelector('iframe[src*="quadro.html"]') || [...document.querySelectorAll('iframe')].find(f => { try { return /quadro\\.html/.test(f.contentWindow.location.pathname); } catch { return false; } });
  let d = null; try { d = quadro && quadro.contentDocument; } catch {}
  const host = id => d && d.getElementById(id);
  const sr = id => { const h = host(id); return h && h.shadowRoot; };
  const visivel = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const texto = id => { const s = sr(id); if (!s) return ''; return [...s.children].filter(c => !/^(STYLE|LINK|SCRIPT)$/.test(c.tagName)).map(c => c.innerText || '').join('\\n').trim(); };
  const num = s => s == null ? null : Number(String(s).replace(/\\./g, '').replace(',', '.'));
  const espera = ms => new Promise(r => setTimeout(r, ms));
  // A tela de entrada aparece na página principal (quadro ainda vazio) ou dentro do quadro, conforme o caminho de carga
  const naPagina = id => !!document.getElementById(id);
  const fase = () => {
    if (d && (host('BasicInfoIdle') || host('BasicInfoV4') || host('BotMenu'))) return 'jogo';
    if (!location.hostname.endsWith('roclassicidle.com.br')) return 'provedor';
    if (host('CharSelectV4') || naPagina('CharSelectV4')) return 'personagens';
    if (host('WinLoginV2') || host('WinLogin') || naPagina('WinLoginV2') || naPagina('WinLogin')) return 'entrada';
    return 'carregando';
  };
  // 😴 Tela preta de sono do jogo (_telaPretaDeEspera: div fixa, z-index 2000000, 1º filho = título). "VOCÊ FOI DORMIR" =
  // ficou 30 min parado na cidade e o jogo pôs para dormir; "DORMINDO" = sono que a pessoa escolheu (ganha EXP). Pode
  // estar na página ou no quadro. Conferido no código do jogo em 28/11/2026.
  const telaDeSono = () => {
    for (const doc of [document, d]) {
      if (!doc || !doc.body) continue;
      for (const t of doc.body.children) {
        if (t.tagName !== 'DIV' || t.style.zIndex !== '2000000') continue;
        const titulo = (t.firstElementChild?.textContent || '').trim().toUpperCase();
        if (/FOI DORMIR|DORMINDO/.test(titulo)) return { tela: t, cidade: /FOI DORMIR/.test(titulo) };
      }
    }
    return null;
  };
  // O resumo da live (a janela só é desenhada depois de aberta uma vez; o que ela mostra é do último desenho)
  const lerLive = () => {
    const L = sr('LiveIdle');
    const r = { canalDoJogo: null };
    try { r.canalDoJogo = d.defaultView.sessionStorage.getItem('rci-live-assistindo'); } catch {}
    if (!L) return r;
    // Antes de a janela ser aberta com os dados do servidor, ela traz o texto padrão ("Twitch não vinculada", "0 / 360
    // min"). Só vale o resumo depois que o jogo desenhou a lista de lives ou marcou o vínculo.
    const desenhada = !!L.querySelector('[data-acao=assistir], .is-vinculada, .is-contando');
    if (!desenhada) return r;
    const titulo = (L.querySelector('.lv-resumo-titulo')?.textContent || '').trim();
    const min = (L.querySelector('.lv-resumo-minutos')?.textContent || '').match(/(\\d+)\\s*\\/\\s*(\\d+)/);
    if (titulo) r.titulo = titulo;
    if (min) { r.minutos = Number(min[1]); r.meta = Number(min[2]); r.metaBatida = r.minutos >= r.meta; }
    if (/não vinculada/i.test(titulo)) r.vinculada = false;
    else if (titulo) r.vinculada = true;
    r.pausado = /^Pausado/i.test(titulo);
    r.contando = !!r.canalDoJogo && !r.pausado;
    return r;
  };
`;

// Fase da conta + o que der para ler no jogo. Tudo opcional: o que não achar fica de fora.
const SONDA = `(() => { ${BASE}
  const f = fase();
  let sono = null; try { const t = telaDeSono(); if (t) sono = t.cidade ? 'cidade' : 'escolhido'; } catch {}
  if (f !== 'jogo') return { fase: f, sono };
  const e = { fase: f, sono };
  try {
    const B = sr('BasicInfoIdle');
    const q = sel => { const el = B && B.querySelector(sel); return el ? el.textContent.trim() : null; };
    const par = s => { const m = String(s || '').match(/([\\d.]+)\\s*\\/\\s*([\\d.]+)/); return m ? [num(m[1]), num(m[2])] : [null, null]; };
    e.personagem = q('.bi-name');
    e.classe = q('.bi-class');
    e.mapa = (q('.bi-local') || '').split('·')[0].trim() || null;
    e.baseNivel = num(q('.bi-blvl-value'));
    e.basePct = num((q('.bi-bexp-pct') || '').replace('%', ''));
    e.classeNivel = num(q('.bi-jlvl-value'));
    e.classePct = num((q('.bi-jexp-pct') || '').replace('%', ''));
    const barras = B ? [...B.querySelectorAll('.bi-bar-text')].map(x => par(x.textContent)) : [];
    if (barras[0]) [e.hp, e.hpMax] = barras[0];
    if (barras[1]) [e.sp, e.spMax] = barras[1];
    [e.peso, e.pesoMax] = par(q('.bi-weight'));
    e.zeny = num(q('.bi-zeny'));
    const con = B && B.querySelector('.bi-conexao');
    if (con) e.conectado = con.classList.contains('is-conectado');
    const ping = B && B.querySelector('.bi-ping');
    if (ping) e.ping = parseInt(ping.textContent, 10) || null;
  } catch {}
  try { const a = sr('CombatCornerIdle')?.querySelector('.cc-btn--auto'); if (a) e.autoCaca = a.classList.contains('is-on'); } catch {}
  try { const dw = sr('DeathWindow')?.querySelector('.dw-card'); e.morto = !!dw && visivel(dw); } catch {}
  try {
    const v = sr('TopMenuIdle')?.querySelector('[data-action=voto]');
    if (v) { e.votoLiberado = v.classList.contains('is-voto-livre'); e.votoTexto = v.getAttribute('title') || ''; }
  } catch {}
  try { e.live = lerLive(); } catch {}
  try { const x = JSON.parse(d.defaultView.localStorage.getItem('EconomiaDeEnergia') || 'null'); e.economia = !!x && x.ligada === true; } catch {}
  // A Análise de Caça do jogo guarda a sessão atual no sessionStorage do quadro: mapa, início, abates, EXP e itens
  // recolhidos (com o id). É dela que sai a Melhor hunt.
  try {
    const a = JSON.parse(d.defaultView.sessionStorage.getItem('ragidle.analiseDeCaca') || 'null');
    const s = a && a.sessao;
    if (s && s.inicio) {
      e.caca = {
        dono: a.dono, mapa: s.mapa, rotulo: s.rotuloDoMapa, inicio: s.inicio, fim: s.fim || null, ultimo: s.ultimo || null,
        abates: s.abatesTotal || 0, expBase: s.expBase || 0, expClasse: s.expClasse || 0,
        monstros: (s.abatesPorMonstro || []).map(([nome, m]) => [nome, m && m.abates || 0]),
        itens: (s.itens || []).map(([nome, it]) => [it && it.itid, it && it.quantidade || 0, nome]).filter(x => x[0]),
        bonus: s.bonusAtual || []
      };
    }
  } catch {}
  return e;
})()`;

// Abre a janela "Assista e ganhe" do jogo, lê o resumo e, se a Twitch estiver vinculada, clica em "Assistir" na live com
// mais espectadores (a lista do jogo já vem nessa ordem), pulando a que saiu do ar. Fecha a janela no fim.
// Com soLer = true, só abre, lê e fecha (para atualizar minutos e vínculo).
const ASSISTIR_LIVE = (pular = '', soLer = false) => `(async () => { ${BASE}
  if (fase() !== 'jogo') return { ok: false, motivo: 'fora-do-jogo' };
  const L0 = sr('LiveIdle');
  const jaAberta = L0 && visivel(L0.querySelector('.lv-resumo-status'));
  if (!jaAberta) {
    const b = sr('LiveAvisoIdle')?.querySelector('[data-acao=abrir]');
    if (!b) return { ok: false, motivo: 'sem-botao-da-live' };
    b.click();
  }
  const L = sr('LiveIdle');
  if (!L) return { ok: false, motivo: 'janela-da-live-nao-abriu' };
  L.querySelector('.lv-aba[data-aba=aovivo]')?.click();
  // O jogo pede o estado ao servidor ao abrir: espera chegar
  for (let k = 0; k < 20 && !L.querySelector('[data-acao=assistir]'); k++) await espera(250);
  await espera(800);
  const live = lerLive();
  const fechar = () => { if (!jaAberta) L.querySelector('[data-acao=fechar]')?.click(); };
  if (${soLer}) { fechar(); return { ok: true, live }; }
  if (live.vinculada === false) { fechar(); return { ok: false, motivo: 'twitch-nao-vinculada', live }; }
  if (live.metaBatida) { fechar(); return { ok: false, motivo: 'meta-batida', live }; }
  const pular = ${JSON.stringify(String(pular || '').toLowerCase())};
  const botoes = [...L.querySelectorAll('[data-acao=assistir]')].filter(b => !b.disabled && b.dataset.canal && b.dataset.canal !== pular);
  if (!botoes.length) { fechar(); return { ok: false, motivo: 'nenhuma-live-no-ar', live }; }
  const b = botoes[0];
  b.click();
  await espera(600);
  fechar();
  return { ok: true, canal: b.dataset.canal, live };
})()`;

// Abre a janela de voto do jogo e clica em "Votar" na primeira plataforma liberada. O jogo abre a página da plataforma
// (window.open), que o app pega e mostra numa janela com a sessão desta conta.
const ABRIR_VOTO = (pular = [], fechar = false) => `(async () => { ${BASE}
  const pular = ${JSON.stringify(pular)};
  if (fase() !== 'jogo') return { ok: false, motivo: 'fora-do-jogo' };
  const top = sr('TopMenuIdle')?.querySelector('[data-action=voto]');
  const V0 = sr('VotoIdle');
  const jaAberta = !!V0 && [...V0.querySelectorAll('.vi-plat')].some(visivel);
  if (!jaAberta) { if (!top) return { ok: false, motivo: 'sem-botao-votar' }; top.click(); }
  const V = sr('VotoIdle');
  for (let k = 0; k < 20 && !(V && V.querySelector('.vi-plat')); k++) await espera(250);
  if (!V || !V.querySelector('.vi-plat')) return { ok: false, motivo: 'janela-de-voto-nao-abriu' };
  // A aba "Votar" (e não a Loja)
  [...V.querySelectorAll('button, [role=tab]')].find(b => b.textContent.trim() === 'Votar' && !b.dataset.acao)?.click();
  await espera(300);
  const b = [...V.querySelectorAll('.vi-plat.is-livre [data-acao=votar]:not([disabled])')]
    .find(x => !pular.includes(x.dataset.plataforma || x.closest('.vi-plat')?.dataset.plataforma));
  if (!b) { if (!jaAberta || ${fechar}) V.querySelector('.vi-close')?.click(); return { ok: false, motivo: 'nada-liberado' }; }
  b.click();
  if (${fechar}) { await espera(1200); V.querySelector('.vi-close')?.click(); }
  return { ok: true, plataforma: b.dataset.plataforma || b.closest('.vi-plat')?.dataset.plataforma };
})()`;

// 🍃 ECONOMIA DE ENERGIA do jogo: ele para de desenhar o mapa (Renderer.pausar) e mostra só um resumo (HP, SP, Bot, EXP/h,
// zeny, itens); a caçada e o Bot seguem. Fica no localStorage 'EconomiaDeEnergia' ({ ligada, _version: 1 }), por conta.
// Ligar: o botão .economia da Janela de Configurações (#Escape), que chama definirEconomia(true) mesmo com a janela
// fechada. Desligar: a tecla Esc, que o jogo escuta na janela do quadro enquanto a economia está ligada.
// Conferido no código do jogo em 26/11/2026.
const ECONOMIA = ligar => `(async () => { ${BASE}
  if (fase() !== 'jogo') return { ok: false, motivo: 'fora-do-jogo' };
  const w = d.defaultView;
  const ligada = () => { try { const x = JSON.parse(w.localStorage.getItem('EconomiaDeEnergia') || 'null'); return !!x && x.ligada === true; } catch { return false; } };
  if (ligada() === ${!!ligar}) return { ok: true, ligada: ligada(), mudou: false };
  if (${!!ligar}) {
    const b = sr('Escape')?.querySelector('.economia');
    if (!b) return { ok: false, motivo: 'sem-botao-economia' };
    b.click();
  } else {
    const tecla = tipo => w.dispatchEvent(new w.KeyboardEvent(tipo, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
    tecla('keydown'); tecla('keyup');
  }
  await espera(300);
  return { ok: ligada() === ${!!ligar}, ligada: ligada(), mudou: true };
})()`;

// 🍃 PERFIL DE GRÁFICOS do jogo (Configurações de Vídeo > Desempenho > Perfil). "muito-leve": até 10 jogadores e 20
// monstros na tela, sem efeitos de habilidade nem auras, sem sombras nem neblina, qualidade 50%, 30 quadros/s e só o
// próprio dano. O seletor .ds-perfil aplica na hora (onEscolherPerfil) e o jogo grava por conta. Abre a janela de
// Gráficos pelo botão .graphics da Janela de Configurações, troca o perfil e fecha.
const PERFIL = perfil => `(async () => { ${BASE}
  if (fase() !== 'jogo') return { ok: false, motivo: 'fora-do-jogo' };
  const quer = ${JSON.stringify(perfil)};
  let G = sr('GraphicsOption');
  const aberta = () => { const s = sr('GraphicsOption'); return !!s && visivel(s.querySelector('.ds-perfil')); };
  const jaAberta = aberta();
  if (!jaAberta) {
    const b = sr('Escape')?.querySelector('.graphics');
    if (!b) return { ok: false, motivo: 'sem-botao-graficos' };
    b.click();
    for (let k = 0; k < 20 && !aberta(); k++) await espera(150);
  }
  G = sr('GraphicsOption');
  const sel = G && G.querySelector('.ds-perfil');
  if (!sel) return { ok: false, motivo: 'janela-de-graficos-nao-abriu' };
  const antes = sel.value;
  if (antes !== quer) {
    if (![...sel.options].some(o => o.value === quer)) return { ok: false, motivo: 'perfil-nao-existe' };
    sel.value = quer;
    sel.dispatchEvent(new d.defaultView.Event('change', { bubbles: true }));
    await espera(200);
  }
  const depois = sel.value;
  if (!jaAberta) G.querySelector('.close')?.click();
  return { ok: depois === quer, antes, depois };
})()`;

// 🔑 ENTRAR DE NOVO — tela de entrada: clica em "Entrar com Google/Discord" do jogo ([data-social] da WinLoginV2, que
// fica na página principal ou dentro do quadro). O jogo leva a página até /social/<provedor>/iniciar, o provedor e volta.
const BASE_TELAS = `${BASE}
  const hostEm = id => (d && d.getElementById(id)) || document.getElementById(id);
  const srEm = id => { const h = hostEm(id); return h && h.shadowRoot; };
`;
const ENTRAR_SOCIAL = provedor => `(async () => { ${BASE_TELAS}
  if (fase() !== 'entrada') return { ok: false, motivo: 'nao-esta-na-entrada', fase: fase() };
  const raiz = srEm('WinLoginV2') || hostEm('WinLoginV2');
  const b = raiz && raiz.querySelector('[data-social=${JSON.stringify(String(provedor))}]');
  if (!b) return { ok: false, motivo: 'sem-botao-${provedor}' };
  if (b.hidden) return { ok: false, motivo: 'provedor-fora-do-ar' };
  b.click();
  return { ok: true };
})()`;

// Tela de personagens: clica no cartão do personagem pelo nome e depois no botão de entrar. Devolve o que viu, para o
// registro, se não achar.
const ESCOLHER_PERSONAGEM = nomePersonagem => `(async () => { ${BASE_TELAS}
  if (fase() !== 'personagens') return { ok: false, motivo: 'nao-esta-nos-personagens', fase: fase() };
  const raiz = srEm('CharSelectV4') || hostEm('CharSelectV4');
  if (!raiz) return { ok: false, motivo: 'sem-tela' };
  const quer = ${JSON.stringify(String(nomePersonagem || ''))}.trim().toLowerCase();
  const nomes = [...raiz.querySelectorAll('.name')].filter(n => n.textContent.trim());
  const alvo = nomes.find(n => n.textContent.trim().toLowerCase() === quer);
  const vistos = nomes.map(n => n.textContent.trim());
  if (!alvo) return { ok: false, motivo: 'personagem-nao-achado', vistos };
  const cartao = alvo.closest('.char_canvas, [class*=slot], li, button') || alvo;
  cartao.click();
  await espera(500);
  const botoes = [...raiz.querySelectorAll('button, .btn, [role=button]')].filter(visivel);
  const entrar = botoes.find(b => /^(entrar|jogar|iniciar|come[çc]ar|ok|start|play)\\b/i.test(b.textContent.trim()))
    || botoes.find(b => /entrar|jogar|start|play/i.test((b.className || '') + ' ' + (b.getAttribute('aria-label') || '')));
  if (!entrar) {
    // Sem botão claro: o duplo clique no cartão também entra no RO clássico
    cartao.dispatchEvent(new d.defaultView.MouseEvent('dblclick', { bubbles: true }));
    return { ok: true, como: 'duplo-clique', botoes: botoes.map(b => b.textContent.trim()).slice(0, 12) };
  }
  entrar.click();
  return { ok: true, como: entrar.textContent.trim() };
})()`;

// Páginas do provedor durante o "entrar de novo". Nunca digita nada: se pedir senha ou código, para e avisa.
//  • Google, escolha de conta: clica na conta gravada (data-identifier) ou, se só houver uma, nela.
//  • Google, tela de permissão do app do jogo: "Continuar".
//  • Discord, autorizar o app do jogo: "Autorizar".
const PASSO_DO_PROVEDOR = contaGoogle => `(async () => {
  const visivel = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const host = location.hostname;
  const texto = (document.body && document.body.innerText) || '';
  if ([...document.querySelectorAll('input[type=password], input[name=Passwd], input[autocomplete=one-time-code], input[type=tel]')].some(visivel)) return { acao: 'pede-pessoa', motivo: 'senha-ou-codigo' };
  if (/(^|\\.)google\\.com$/.test(host)) {
    const contas = [...document.querySelectorAll('[data-identifier], [data-email]')].filter(visivel);
    if (contas.length) {
      const quer = ${JSON.stringify(String(contaGoogle || '').toLowerCase())};
      const alvo = contas.find(c => (c.dataset.identifier || c.dataset.email || '').toLowerCase() === quer) || (contas.length === 1 ? contas[0] : null);
      if (!alvo) return { acao: 'pede-pessoa', motivo: 'varias-contas-google' };
      alvo.click();
      return { acao: 'clicou', em: 'conta-google' };
    }
    const cont = [...document.querySelectorAll('button, [role=button]')].filter(visivel).find(b => /^(continuar|continue|permitir|allow)$/i.test(b.textContent.trim()));
    if (cont && /roclassicidle/i.test(texto)) { cont.click(); return { acao: 'clicou', em: 'permissao-google' }; }
    return { acao: 'esperando' };
  }
  if (/(^|\\.)discord\\.com$/.test(host)) {
    const aut = [...document.querySelectorAll('button')].filter(visivel).find(b => /^(autorizar|authorize)$/i.test(b.textContent.trim()));
    if (aut) { aut.click(); return { acao: 'clicou', em: 'autorizar-discord' }; }
    if (/fazer login|log in|entrar/i.test(texto) && document.querySelector('input[name=email]')) return { acao: 'pede-pessoa', motivo: 'discord-sem-login' };
    return { acao: 'esperando' };
  }
  return { acao: 'esperando' };
})()`;

// Na escolha de conta do Google durante um login feito pela pessoa: avisa ao app qual conta ela clicou (para o
// "entrar de novo" saber qual escolher). Vai pelo console da página, que o app escuta.
const GRAVAR_CONTA_GOOGLE = `(() => {
  if (window.__romGravaGoogle) return; window.__romGravaGoogle = true;
  document.addEventListener('click', ev => {
    const c = ev.target && ev.target.closest && ev.target.closest('[data-identifier], [data-email]');
    if (c) console.log('ROMULTI_CONTA_GOOGLE:' + (c.dataset.identifier || c.dataset.email || ''));
  }, true);
})()`;

// 🌀 Teleportar até o líder: o botão redondo do painel de grupo do jogo (janela PartyHud, .ph-ir-ao-lider; título
// "Teleportar até o líder"). Só aparece para quem está num grupo e não é o líder; aria-disabled quando o líder está
// offline (o motivo vem em data-motivo). O resultado volta no recado do painel (.ph-recado, .is-problema quando falha).
// Conferido no código do jogo em 27/11/2026.
const IR_AO_LIDER = `(async () => { ${BASE}
  if (fase() !== 'jogo') return { erro: 'fora-do-jogo' };
  const P = sr('PartyHud');
  const b = P && P.querySelector('.ph-ir-ao-lider');
  if (!b) return { erro: 'sem-botao' };
  if (b.getAttribute('aria-disabled') === 'true') return { erro: 'desabilitado', motivo: b.dataset.motivo || '' };
  const lider = [...P.querySelectorAll('.ph-membro.is-lider')].map(m => m.textContent.replace(/\s+/g, ' ').trim())[0] || '';
  b.click();
  await espera(3000);
  const r = P.querySelector('.ph-recado');
  const recado = r && !r.hidden ? (r.textContent || '').trim() : '';
  const problema = !!r && !r.hidden && r.classList.contains('is-problema');
  return { ok: !problema, recado, lider };
})()`;

// 🔑 Entrada recusada: depois do Google/Discord o servidor de login às vezes recusa a conexão e o jogo mostra, por cima
// do "Por favor, aguarde" (WinLoading), a caixa WinMSG "Sua conta está criada, mas não deu para entrar sozinho desta vez"
// (onConnectionRefused com login social pendente, no código do jogo). Visto em 27/11/2026 em 3 das 4 contas ao reabrir o
// app, logo depois de fechar. O OK da caixa volta para a tela de entrada, onde dá para tentar de novo.
const OK_DA_RECUSA = `(() => { ${BASE}
  const h = host('WinMSG');
  if (!h) return { recusa: false };
  const R = h.shadowRoot || h;
  // textContent: o innerText dessa caixa vem sem as letras "s" (visto em 27/11/2026)
  const txt = [...R.children].filter(c => !/STYLE|LINK/.test(c.tagName)).map(c => c.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
  if (!/não deu para entrar/i.test(txt)) return { recusa: false, txt: txt.slice(0, 160) };
  const ok = R.querySelector('.btn.ri-btn') || [...R.querySelectorAll('button, .btn')].find(b => /^ok$/i.test((b.textContent || '').trim()));
  if (ok) ok.click();
  return { recusa: true, clicou: !!ok };
})()`;

// 😴 Acordar: só o sono que o jogo impôs por ficar 30 min parado na cidade ("VOCÊ FOI DORMIR"). O "DORMINDO" que a pessoa
// escolheu para ganhar EXP dormindo nunca é tocado.
const ACORDAR = `(() => { ${BASE}
  const s = telaDeSono();
  if (!s) return { ok: false, motivo: 'sem-tela' };
  if (!s.cidade) return { ok: false, motivo: 'sono-escolhido' };
  const b = [...s.tela.querySelectorAll('button')].find(x => /acordar/i.test(x.textContent || ''));
  if (!b) return { ok: false, motivo: 'sem-botao' };
  if (b.disabled) return { ok: true, ja: true };
  b.click();
  return { ok: true };
})()`;

// 🍃 Animações sem fim: o menu do topo do jogo tem ~19 animações CSS infinitas (efeitos de Black Friday e Temporada:
// órbita, estrelas, raios, halo). Elas rodam a 60 quadros/s mesmo na Economia de energia, e cada quadro recalcula o
// estilo de uma página com 50 mil elementos: em 29/11/2026 cada conta fora de vista gastava 80-95% de um núcleo; sem
// elas, 20%. Aqui só as INFINITAS são pausadas (as curtas seguem, porque o jogo pode esperar o fim delas). Novas
// janelas criam animações novas, então roda a cada ciclo. pausar=false solta todas (a conta voltou à tela).
const ANIMACOES = pausar => `(() => { ${BASE}
  if (!d) return { n: 0 };
  let n = 0;
  const lista = [...d.getAnimations({ subtree: true })];
  const ir = r => { for (const e of r.querySelectorAll('*')) if (e.shadowRoot) { lista.push(...e.shadowRoot.getAnimations()); ir(e.shadowRoot); } };
  ir(d);
  for (const a of lista) {
    let infinita = false; try { infinita = a.effect && a.effect.getComputedTiming().iterations === Infinity; } catch {}
    if (!infinita) continue;
    if (${pausar ? 'true' : 'false'} && a.playState === 'running') { a.pause(); a.__romPausada = true; n++; }
    else if (${pausar ? 'false' : 'true'} && a.playState === 'paused' && a.__romPausada) { a.play(); a.__romPausada = false; n++; }
  }
  return { n, total: lista.length };
})()`;

// 🗳 Na página da plataforma de voto (Top Idle, IdleRank), já com o login dela na sessão da conta: clica no botão de
// votar e lê o resultado. Conferido em 29/11/2026: no IdleRank é "Confirmar voto" e a resposta é "VOTO CONFIRMADO"; no
// Top Idle, "Votar agora" (na 1ª vez, mais "Autorizar e votar") e o botão vira "Volte em 12h" (ou 24h) desligado.
// Nunca entra em conta nem resolve captcha: login pedido ou captcha na tela = devolve para a pessoa.
const CONFIRMAR_VOTO = `(async () => {
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const vis = e => !!e && e.getClientRects().length > 0;
  const limpa = t => String(t || '').replace(/\\s+/g, ' ').trim();
  let clicou = false, autorizou = false;
  for (let k = 0; k < 25; k++) {
    const txt = document.body ? document.body.innerText : '';
    if (/voto confirmado|obrigad[oa] por votar|voto registrado|voto computado/i.test(txt)) return { r: 'confirmado' };
    if ([...document.querySelectorAll('iframe')].some(f => /turnstile|challenges\\.cloudflare|recaptcha|hcaptcha/i.test(f.src))
      || document.querySelector('.cf-turnstile, .g-recaptcha, .h-captcha')) return { r: 'captcha' };
    const bs = [...document.querySelectorAll('button, a[role=button], input[type=submit]')].filter(vis);
    const volte = bs.find(b => /volte em/i.test(b.textContent || b.value || ''));
    if (volte) return { r: clicou ? 'confirmado' : 'aguardar', texto: limpa(volte.textContent) };
    const quer = b => !b.disabled && /^(confirmar voto|votar)/i.test(limpa(b.textContent || b.value));
    const b = bs.filter(quer).sort((x, y) => (/primary/.test(y.className) ? 1 : 0) - (/primary/.test(x.className) ? 1 : 0))[0];
    if (b && !clicou) { b.click(); clicou = true; await espera(3500); continue; }
    // Top Idle, na 1ª vez de cada código do jogo: "Receber recompensa pelo voto?" com o código já preenchido pelo jogo
    // e o botão "Autorizar e votar" (visto em 29/11/2026). É o caminho normal para a recompensa chegar no jogo.
    const autorizar = bs.find(x => !x.disabled && /^autorizar e votar/i.test(limpa(x.textContent)));
    if (autorizar && !autorizou) { autorizar.click(); autorizou = true; await espera(4000); continue; }
    if (!b && !clicou && k > 6 && /fazer login|entre para votar|entrar para votar/i.test(txt) && !/\\bsair\\b/i.test(txt)) return { r: 'login' };
    await espera(1000);
  }
  return { r: clicou ? 'clicou-sem-resposta' : 'sem-botao', texto: limpa((document.body?.innerText || '').slice(0, 200)) };
})()`;

module.exports = { SONDA, IR_AO_LIDER, OK_DA_RECUSA, ACORDAR, ANIMACOES, CONFIRMAR_VOTO, ASSISTIR_LIVE, ABRIR_VOTO, ECONOMIA, PERFIL, ENTRAR_SOCIAL, ESCOLHER_PERSONAGEM, PASSO_DO_PROVEDOR, GRAVAR_CONTA_GOOGLE };

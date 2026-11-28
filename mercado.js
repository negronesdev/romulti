// Preços do Mercado do jogo e 📡 Radar de oportunidades.
// Fonte: a API pública do jogo, sem login (a mesma que o jogo usa para mostrar o preço nas dicas dos itens):
//   GET /rmt/mercado/precos      → { precos: { itemId: { precoBaseZeny, variacaoPercentual, estoque } }, vendaveis, geradoEm }
//                                   precoBaseZeny = menor preço anunciado agora (refino 0); variacaoPercentual = contra a
//                                   média de 7 dias. Uma chamada traz todos os itens (857 em 26/11/2026). O jogo pede a
//                                   cada 3 min; aqui, a cada 5.
//   GET /rmt/mercado/item/{id}?moeda=ZENY → variações por refino: precoBaseMinor, media7DiasMinor, negociacoes (7 dias)
//   GET /rmt/mercado/agrupado?pagina=N   → 48 por página, com nome, categoria e ícone (usado para o catálogo de nomes)
// Em Zeny, "Minor" é o zeny inteiro (Jellopy: precoBaseMinor 6 = precoBaseZeny 6).
const fs = require('fs');
const path = require('path');

const API = 'https://api.roclassicidle.com.br';
const CATEGORIAS_RADAR_PADRAO = ['materiais', 'consumiveis', 'cartas', 'outros'];

function criar({ pastaDados, log, avisar, aoMudar }) {
  const arqCatalogo = path.join(pastaDados, 'mercado-catalogo.json');
  const arqHistorico = path.join(pastaDados, 'mercado-historico.json');
  const arqRadar = path.join(pastaDados, 'radar.json');

  let precos = {};            // itemId -> { precoBaseZeny, variacaoPercentual, estoque }
  let precosEm = 0;
  let catalogo = ler(arqCatalogo, { itens: {}, em: 0 });        // itemId -> { nome, categoria, tipo, icone }
  let historico = ler(arqHistorico, { dias: {} });              // 'AAAA-MM-DD' -> { itemId: precoBaseZeny }
  const radarSalvo = ler(arqRadar, {});
  const radar = {
    opcoes: {
      ligado: true,
      descontoMin: 40,       // % abaixo da média de 7 dias
      negociacoesMin: 5,     // vendas nos últimos 7 dias (o item tem saída)
      precoMin: 100,         // zeny: ignora miudeza
      lucroMin: 500,         // zeny por unidade entre o preço e a média
      categorias: CATEGORIAS_RADAR_PADRAO,
      avisos: true,
      ...(radarSalvo.opcoes || {})
    },
    achados: radarSalvo.achados || [],   // [{ itemId, nome, preco, media, desconto, negociacoes, estoque, em }]
    ultimaVarredura: 0,
    erro: ''
  };
  const avisados = new Map(); // itemId -> { preco, em } do último aviso do Windows
  const conferidos = new Map(); // itemId -> quando foi conferido no detalhe (não repete por 30 min)

  function ler(arq, padrao) { try { return { ...padrao, ...JSON.parse(fs.readFileSync(arq, 'utf8')) }; } catch { return padrao; } }
  function gravar(arq, obj) { try { fs.writeFileSync(arq, JSON.stringify(obj)); } catch {} }

  async function pedir(rota) {
    const r = await fetch(API + rota, { headers: { 'User-Agent': 'ROMulti', Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status} em ${rota}`);
    return r.json();
  }

  async function atualizarPrecos() {
    const j = await pedir('/rmt/mercado/precos');
    if (!j?.precos) throw new Error('resposta sem preços');
    precos = j.precos;
    precosEm = Date.now();
    // Um retrato por dia (o último do dia vale), para histórico e gráficos. Guarda 60 dias.
    const dia = new Date().toISOString().slice(0, 10);
    const retrato = {};
    for (const [id, p] of Object.entries(precos)) if (p?.precoBaseZeny) retrato[id] = p.precoBaseZeny;
    historico.dias[dia] = retrato;
    const dias = Object.keys(historico.dias).sort();
    while (dias.length > 60) delete historico.dias[dias.shift()];
    gravar(arqHistorico, historico);
  }

  // Nomes, categorias e ícones de todos os itens anunciados (≈ 42 páginas). Uma vez por dia, devagar.
  async function atualizarCatalogo() {
    if (Date.now() - (catalogo.em || 0) < 24 * 3600e3 && Object.keys(catalogo.itens).length) return;
    const itens = { ...catalogo.itens };
    for (let pag = 1; pag <= 80; pag++) {
      const j = await pedir(`/rmt/mercado/agrupado?pagina=${pag}&ordem=padrao`);
      for (const g of j.grupos || []) itens[g.itemId] = { nome: g.nome, categoria: g.categoria, tipo: g.tipo, icone: g.icone };
      if (!j.grupos?.length || pag * (j.porPagina || 48) >= (j.total || 0)) break;
      await new Promise(r => setTimeout(r, 700));
    }
    catalogo = { itens, em: Date.now() };
    gravar(arqCatalogo, catalogo);
    log(`📡 catálogo do mercado: ${Object.keys(itens).length} itens`);
  }

  const nomeDe = id => catalogo.itens[id]?.nome || `Item ${id}`;
  const precoDe = id => precos[id]?.precoBaseZeny ?? null;

  // Radar: candidatos pela tabela (variação ≤ −desconto, só das categorias escolhidas: equipamento tem preço por refino e
  // runas, e o agrupado engana), conferidos no histórico de vendas do item (refino 0). Até 20 conferências por varredura;
  // o item conferido só volta a ser olhado em 30 min, então as rodadas vão passando pela lista.
  async function varrerRadar() {
    const o = radar.opcoes;
    const candidatos = Object.entries(precos)
      .filter(([id, p]) => p && p.precoBaseZeny >= o.precoMin && p.estoque > 0 && p.variacaoPercentual != null && p.variacaoPercentual <= -o.descontoMin)
      .filter(([id]) => o.categorias.includes(catalogo.itens[id]?.categoria))
      .sort((a, b) => a[1].variacaoPercentual - b[1].variacaoPercentual);
    const agora = Date.now();
    let novos = [];
    let feitos = 0;
    for (const [id] of candidatos) {
      if (feitos >= 20) break;
      if (agora - (conferidos.get(id) || 0) < 30 * 60e3) continue;
      conferidos.set(id, agora);
      feitos++;
      let det;
      try { det = await pedir(`/rmt/mercado/item/${Number(id)}/variacao?refino=0&dias=7&moeda=ZENY`); } catch { continue; }
      const preco = det.ficha?.precoBaseMinor;
      const ref = referencia(det.historico);
      const vendas = (det.historico || []).reduce((s, d) => s + (d.vendas || 0), 0);
      if (!preco || !ref) continue;
      const item = det.anuncios?.[0]?.item;
      const cat = item?.categoria || catalogo.itens[id]?.categoria;
      if (item) catalogo.itens[id] = { nome: item.nome, categoria: item.categoria, tipo: item.tipo, icone: item.icone };
      const desconto = Math.round((1 - preco / ref) * 100);
      // Lucro por unidade revendendo pela referência, já tirada a taxa do mercado (taxaBps; 500 = 5% em 26/11/2026)
      const taxa = (det.anuncios?.[0]?.taxaBps ?? 500) / 10000;
      const lucro = Math.round(ref * (1 - taxa) - preco);
      const ok = desconto >= o.descontoMin && vendas >= o.negociacoesMin && lucro >= o.lucroMin && (!cat || o.categorias.includes(cat));
      const estoque = (det.vendedores || []).filter(x => x.precoUnitarioMinor === preco).reduce((s, x) => s + (x.quantidade || 0), 0);
      const achado = { itemId: Number(id), nome: item?.nome || nomeDe(id), categoria: cat, icone: item?.icone || catalogo.itens[id]?.icone,
        preco, media: ref, desconto, lucro, negociacoes: vendas, estoque, em: agora };
      radar.achados = radar.achados.filter(a => a.itemId !== achado.itemId);
      if (ok) { radar.achados.unshift(achado); novos.push(achado); }
      await new Promise(r => setTimeout(r, 400));
    }
    // Achado de mais de 2 h sai da lista (o anúncio provavelmente já foi comprado)
    radar.achados = radar.achados.filter(a => agora - a.em < 2 * 3600e3).slice(0, 60);
    radar.ultimaVarredura = agora;
    gravar(arqRadar, { opcoes: radar.opcoes, achados: radar.achados });
    // Aviso só do que é novidade: o mesmo item no mesmo preço (ou mais caro) não avisa de novo por 6 h. Em 27/11/2026 a
    // Safira a 150.000 z avisou a cada 30 min a tarde toda.
    const avisaveis = novos.filter(a => {
      const v = avisados.get(a.itemId);
      return !v || a.preco < v.preco || agora - v.em > 6 * 3600e3;
    });
    for (const a of avisaveis) avisados.set(a.itemId, { preco: a.preco, em: agora });
    if (avisaveis.length && o.avisos) {
      const top = avisaveis.sort((a, b) => b.lucro - a.lucro)[0];
      novos = avisaveis;
      avisar('📡 Radar do Mercado', novos.length === 1
        ? `${top.nome}: ${fmt(top.preco)} (média ${fmt(top.media)}, −${top.desconto}%)`
        : `${novos.length} oportunidades. Melhor: ${top.nome} a ${fmt(top.preco)} (−${top.desconto}%)`);
    }
    if (novos.length) log(`📡 radar: ${novos.map(a => `${a.nome} ${a.preco}/${a.media}`).join(', ')}`);
  }

  async function ciclo() {
    try {
      await atualizarPrecos();
      radar.erro = '';
      // O Radar precisa das categorias: na 1ª vez espera o catálogo; depois ele se renova em paralelo, 1x por dia
      if (!Object.keys(catalogo.itens).length) await atualizarCatalogo();
      else atualizarCatalogo().catch(e => log(`📡 catálogo: ${e.message}`));
      if (radar.opcoes.ligado) await varrerRadar();
    } catch (e) {
      radar.erro = String(e.message || e);
      log(`📡 mercado: ${radar.erro}`);
    }
    aoMudar();
  }

  let timer = null;
  function ligar() { if (timer) return; setTimeout(ciclo, 5000); timer = setInterval(ciclo, 5 * 60e3); }

  function salvarOpcoes(novo) {
    const o = radar.opcoes;
    const n = (v, min, max, pad) => { const x = Number(v); return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : pad; };
    if (novo && typeof novo === 'object') {
      if ('ligado' in novo) o.ligado = !!novo.ligado;
      if ('avisos' in novo) o.avisos = !!novo.avisos;
      if ('descontoMin' in novo) o.descontoMin = n(novo.descontoMin, 5, 95, 40);
      if ('negociacoesMin' in novo) o.negociacoesMin = n(novo.negociacoesMin, 0, 1000, 5);
      if ('precoMin' in novo) o.precoMin = n(novo.precoMin, 0, 1e9, 100);
      if ('lucroMin' in novo) o.lucroMin = n(novo.lucroMin, 0, 1e9, 500);
      if (Array.isArray(novo.categorias)) o.categorias = novo.categorias.filter(c => typeof c === 'string').slice(0, 10);
    }
    conferidos.clear();
    gravar(arqRadar, { opcoes: o, achados: radar.achados });
    aoMudar();
  }

  return {
    ligar, ciclo, salvarOpcoes, nomeDe, precoDe,
    estado: () => ({ opcoes: radar.opcoes, achados: radar.achados, ultimaVarredura: radar.ultimaVarredura, erro: radar.erro, precosEm, itensComPreco: Object.keys(precos).length })
  };
}

// Preço de referência: a mediana dos preços médios de cada dia, pesada pelas unidades vendidas. A média simples de 7 dias
// do jogo é distorcida por vendas absurdas (visto em 26/11/2026: Suco de Banana com UMA venda de 1 bilhão de zeny; média
// 22,7 milhões; mediana ponderada 37.250).
function referencia(historico) {
  const dias = (historico || []).filter(d => d && d.mediaMinor > 0 && d.unidades > 0).map(d => [d.mediaMinor, d.unidades]).sort((a, b) => a[0] - b[0]);
  const total = dias.reduce((s, d) => s + d[1], 0);
  if (!total) return null;
  let acc = 0;
  for (const [v, u] of dias) { acc += u; if (acc >= total / 2) return v; }
  return dias[dias.length - 1][0];
}

function fmt(z) { return `${Number(z).toLocaleString('pt-BR')} z`; }

module.exports = { criar };

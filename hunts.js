// 🏆 Melhor hunt: guarda as sessões da Análise de Caça de cada conta e compara os mapas por EXP/h e zeny/h.
// Uma sessão = o que o jogo mostra na Análise de Caça (mapa, início, abates, EXP, itens). O jogo começa uma sessão nova
// ao trocar de mapa ou ao "Zerar"; aqui, cada início diferente é uma sessão.
// O zeny/h é o valor dos itens recolhidos pelo MENOR preço anunciado agora no Mercado (refino 0), dividido pelo tempo.
// Itens sem anúncio contam zero e aparecem como "sem preço". Zeny que cai direto e venda para NPC não entram.
const fs = require('fs');
const path = require('path');

const MIN_SESSAO_MS = 5 * 60e3; // sessão com menos de 5 min não entra no ranking (amostra curta demais)

function criar({ pastaDados, precoDe }) {
  const arq = path.join(pastaDados, 'hunts.json');
  let dados = { sessoes: [] };
  try { dados = { sessoes: [], ...JSON.parse(fs.readFileSync(arq, 'utf8')) }; } catch {}
  let sujo = false;

  function gravar() {
    if (!sujo) return;
    sujo = false;
    try { fs.writeFileSync(arq, JSON.stringify(dados)); } catch {}
  }
  setInterval(gravar, 60e3);

  const duracao = s => Math.max(0, (s.fim || s.ultimo || s.inicio) - s.inicio);

  // Chamado a cada leitura da sonda
  function registrar(conta, personagem, classe, nivel, caca) {
    if (!caca?.inicio || !caca.mapa) return;
    const chave = `${caca.dono}|${caca.inicio}`;
    let s = dados.sessoes.find(x => x.chave === chave);
    if (!s) {
      s = { chave, conta, inicio: caca.inicio };
      dados.sessoes.push(s);
      if (dados.sessoes.length > 1000) dados.sessoes.splice(0, dados.sessoes.length - 1000);
    }
    Object.assign(s, {
      conta, personagem, classe, nivel, dono: caca.dono, mapa: caca.mapa, rotulo: caca.rotulo,
      fim: caca.fim, ultimo: caca.ultimo, abates: caca.abates, expBase: caca.expBase, expClasse: caca.expClasse,
      monstros: caca.monstros, itens: caca.itens
    });
    sujo = true;
  }

  function valorDosItens(itens) {
    let zeny = 0, semPreco = 0;
    const lista = [];
    for (const [id, qtd, nome] of itens || []) {
      const p = precoDe(id);
      if (p == null) { semPreco += qtd; lista.push({ id, nome, qtd, preco: null, total: 0 }); continue; }
      zeny += p * qtd;
      lista.push({ id, nome, qtd, preco: p, total: p * qtd });
    }
    lista.sort((a, b) => b.total - a.total);
    return { zeny, semPreco, lista };
  }

  // Números de uma sessão (para o painel das contas)
  function resumoSessao(caca) {
    if (!caca?.inicio) return null;
    const ms = duracao(caca);
    // Com menos de 5 min de amostra, a conta por hora explode (visto: 31 mil EXP/h com segundos de caçada)
    const h = ms >= MIN_SESSAO_MS ? ms / 3600e3 : 0;
    const v = valorDosItens(caca.itens);
    return {
      mapa: caca.rotulo || caca.mapa, minutos: Math.round(ms / 60e3), abates: caca.abates,
      expBaseH: h > 0 ? Math.round(caca.expBase / h) : null,
      expClasseH: h > 0 ? Math.round(caca.expClasse / h) : null,
      abatesH: h > 0 ? Math.round(caca.abates / h) : null,
      zeny: v.zeny, zenyH: h > 0 ? Math.round(v.zeny / h) : null, semPreco: v.semPreco,
      melhores: v.lista.slice(0, 5)
    };
  }

  // Ranking por mapa (opcionalmente só de um personagem)
  function ranking(filtroPersonagem = '') {
    const porMapa = new Map();
    for (const s of dados.sessoes) {
      if (filtroPersonagem && s.personagem !== filtroPersonagem) continue;
      const ms = duracao(s);
      if (ms < MIN_SESSAO_MS) continue;
      const m = porMapa.get(s.mapa) || { mapa: s.mapa, rotulo: s.rotulo, ms: 0, sessoes: 0, abates: 0, expBase: 0, expClasse: 0, itens: new Map(), personagens: new Set(), niveis: [] };
      m.ms += ms; m.sessoes++; m.abates += s.abates || 0; m.expBase += s.expBase || 0; m.expClasse += s.expClasse || 0;
      if (s.personagem) m.personagens.add(s.personagem);
      if (s.nivel) m.niveis.push(s.nivel);
      for (const [id, qtd, nome] of s.itens || []) {
        const it = m.itens.get(id) || [id, 0, nome];
        it[1] += qtd; m.itens.set(id, it);
      }
      porMapa.set(s.mapa, m);
    }
    const linhas = [...porMapa.values()].map(m => {
      const h = m.ms / 3600e3;
      const v = valorDosItens([...m.itens.values()]);
      return {
        mapa: m.mapa, rotulo: m.rotulo, horas: Math.round(h * 10) / 10, sessoes: m.sessoes,
        abatesH: Math.round(m.abates / h), expBaseH: Math.round(m.expBase / h), expClasseH: Math.round(m.expClasse / h),
        zenyH: Math.round(v.zeny / h), semPreco: v.semPreco, melhores: v.lista.slice(0, 4),
        personagens: [...m.personagens], niveis: m.niveis.length ? [Math.min(...m.niveis), Math.max(...m.niveis)] : null
      };
    });
    return linhas.sort((a, b) => b.zenyH - a.zenyH);
  }

  const personagens = () => [...new Set(dados.sessoes.map(s => s.personagem).filter(Boolean))].sort();

  function apagarTudo() { dados.sessoes = []; sujo = true; gravar(); }

  return { registrar, resumoSessao, ranking, personagens, apagarTudo, gravar, valorDosItens };
}

module.exports = { criar, MIN_SESSAO_MS };

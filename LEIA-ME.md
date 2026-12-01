# ROMulti — notas técnicas

Abre até 4 contas do Ragnarok Classic Idle (play.roclassicidle.com.br) em abas internas, cada uma com login separado.
Feito no molde do PokeMulti (Electron), em 26/11/2026.

## Abrir

```
Iniciar.bat
```

Rodando do código: `npm install` uma vez e depois `npm start` (ou `Iniciar.bat`). Dados (logins, config, `app.log`) ficam
em `Documents\ROMulti-dados`.

Para testes: `ROMULTI_DEPURAR=1` abre a porta 9333 do DevTools.

## Fase 1

- **4 contas**, Ctrl+1..4, ⊞ grade 2x2, 🎞 quadros/s da conta à vista, 🍃 menos animação, 🔇 só a conta à vista com som.
  As contas fora da vista ficam "visíveis" fora da janela a 5 quadros/s: escondida de verdade, a página recebe 0 quadros
  e o jogo para (medido em 26/11/2026).
- **Barra por conta:** personagem, nível e EXP, HP, peso, conexão. Lido das janelas do jogo (`sonda.js`), pelas classes
  `bi-*` do painel Personagem.
- **📺 Assista e ganhe:** clica em "Assistir" na live com mais espectadores da lista do jogo e abre a live fora da tela,
  sem som, em 160p, na sessão da conta. O jogo é quem conta o tempo (manda "assistindo" a cada 55 s) e exige a Twitch
  vinculada na conta. Para na meta do dia (360 min) e troca de live quando o jogo diz "fora do ar".
  Testado em 26/11/2026 na Conta 1: "Assistindo tiogoltz", 85/360 min contando. Canal pequeno sem as qualidades baixas
  fica em 720p mesmo com o 160p salvo (recarrega 1 vez para tentar).
- **🗳 Voto:** pisca quando o jogo marca voto livre; o clique abre a janela de voto do jogo, clica em "Votar" na
  plataforma liberada e mostra a página dela numa janela com a sessão da conta. O clique final de votar é da pessoa.
- **🛟 Vigias / 🔔 avisos:** o jogo NÃO guarda o login (recarregar = entrar de novo, com a verificação da Cloudflare).
  Por isso a vigia só recarrega a conta presa no carregamento ANTES de entrar. Morte, peso ≥ 90%, voto liberado, conta
  que caiu para a tela de entrada, sem conexão há 1 min e Auto Caça com EXP parada há 10 min viram aviso do Windows.

## Marcas do jogo usadas (conferidas em 26/11/2026)

| O quê | Onde |
|---|---|
| Fase | quadro `quadro.html`; `BasicInfoIdle` = no jogo, `CharSelectV4` = personagens, `WinLoginV2` = entrada |
| Status | `BasicInfoIdle`: `.bi-name`, `.bi-local`, `.bi-blvl-value`, `.bi-bexp-pct`, `.bi-bar-text` (HP, SP), `.bi-weight`, `.bi-zeny`, `.bi-conexao.is-conectado` |
| Auto Caça | `CombatCornerIdle .cc-btn--auto.is-on` |
| Morte | `DeathWindow .dw-card` visível |
| Voto | `TopMenuIdle [data-action=voto].is-voto-livre`; janela `VotoIdle .vi-plat.is-livre [data-acao=votar]` |
| Live | `LiveAvisoIdle [data-acao=abrir]`; `LiveIdle .lv-resumo-titulo`, `.lv-resumo-minutos`, `[data-acao=assistir][data-canal]`; canal em `sessionStorage['rci-live-assistindo']` do quadro |

## Fase 2 (26/11/2026)

- **📊 Painel** (`painel.html`): aba Contas, com um cartão por conta (nível, classe, HP, peso, live, Auto Caça, voto, zeny e a
  caçada atual com EXP/h, zeny/h e os itens que mais renderam); aba Melhor hunt, com os mapas ordenados por zeny/h e
  filtro por personagem.
- **🏆 Melhor hunt** (`hunts.js`): a sonda lê a Análise de Caça do jogo (`sessionStorage['ragidle.analiseDeCaca']` do
  quadro: mapa, início, abates, EXP e itens com id). Cada início é uma sessão, guardada em `hunts.json` (até 1000). O
  ranking soma as sessões de 5 min ou mais por mapa. O zeny/h usa o menor preço anunciado agora (refino 0); zeny que cai
  direto e venda ao NPC não entram.
- **📡 Radar do Mercado** (`mercado.js`, `radar.html`): a cada 5 min, `GET /rmt/mercado/precos` (todos os itens de uma vez;
  o jogo pede a cada 3). Os itens com variação ≤ −desconto, nas categorias escolhidas, são conferidos em
  `/rmt/mercado/item/{id}/variacao?refino=0&dias=7&moeda=ZENY` (até 20 por rodada). A referência é a **mediana das
  médias diárias, pesada pelas unidades vendidas**: a média de 7 dias do jogo é distorcida por vendas absurdas (Suco de
  Banana com uma venda de 1 bilhão: média 22,7 milhões, mediana 37.250). O lucro desconta a taxa do Mercado (`taxaBps`,
  5%). Equipamento fica de fora por padrão (preço depende de refino e runas). A compra é sempre da pessoa.
- Preço de cada dia guardado em `mercado-historico.json` (60 dias) e nomes/categorias em `mercado-catalogo.json` (1x por dia).
- `ROMULTI_DADOS=<pasta>` abre o app com outra pasta de dados (testes sem mexer nos logins).

Cuidado: a página do jogo pode ter mais de um iframe (a verificação da Cloudflare cria um vazio antes). O quadro do jogo
é o de `quadro.html`.

## Desempenho (26/11/2026)

Medido com as 4 contas no jogo e 1 live, antes das mudanças: 3,4 núcleos e 4,8 GB; a placa de vídeo sozinha 1,6 núcleo
e 1 GB (o mapa WebGL de cada conta), cada conta 0,3 a 0,4 núcleo.

Perfis do jogo: `qualidade` (Qualidade máxima), `equilibrado` (padrão), `leve`, `muito-leve`. Desligando o 🍃, cada
conta volta ao perfil que tinha antes (`cfg.perfilAntes`, pelo personagem; sem registro, `equilibrado`).

O 🍃 Ultra leve usa as opções do próprio jogo, pelas telas dele (recarregar derruba o login, então nada via localStorage):
- perfil **Muito leve** (`#GraphicsOption .ds-perfil`, aberto por `#Escape .graphics`) em toda conta que entra no jogo;
- **Economia de energia** (`#Escape .economia` liga; a tecla Esc desliga) nas contas fora de vista: o jogo pausa o
  desenho do mapa e mostra só um resumo; caçada e Bot seguem. Estado em `localStorage['EconomiaDeEnergia']`.
- A live fica em 480x270 fora da tela (o player da Twitch escolhe a qualidade pelo tamanho).
- O Painel mostra CPU e memória de cada conta, da live e da placa de vídeo (`app.getAppMetrics`).

Depois (26/11/2026, 🍃 ligado, conta 1 à vista, 2 a 4 na economia, 1 live): **1,8 núcleo** (era 3,4) e 4,4 GB; placa de
vídeo 0,75 núcleo (era 1,6); cada conta fora de vista 0,12 a 0,16 núcleo (era 0,3 a 0,4); a live 0,05.

**Animações sem fim (29/11/2026):** o menu do topo do jogo tem ~19 animações CSS infinitas (efeitos de Black Friday e
Temporada). A economia do jogo não as para, e o limitador de quadros do app (que troca o requestAnimationFrame) não as
alcança: cada conta recalculava o estilo ~55 vezes por segundo numa página de 50 mil elementos (o chat sozinho tem ~10
mil). Cada conta fora de vista gastava 80-95% de um núcleo e o app chegou a 4,5 núcleos. Com o 🍃, as animações
infinitas ficam pausadas em todas as contas (também na que está na tela, desde 29/11/2026) (`ANIMACOES` em `sonda.js`; as curtas seguem, porque o jogo pode
esperar o fim delas): 10-14% por conta e o app em 2,3 núcleos.

Na economia o jogo congela o painel de status (EXP, ping, "conectado"): a vigia usa os abates e o último evento da
Análise de Caça nessas contas.

## 🔑 Login (26/11/2026)

- **Recarregar não derruba o login:** a conta volta sozinha ao jogo em 1 a 2 min. **Fechar o app derruba.** Não há
  cookie nem token visível (só `cf_clearance` da Cloudflare); a sessão deve viver num Service Worker do jogo.
- O quadro do jogo tem `onbeforeunload`; no Electron isso cancela a recarga em silêncio. O app aceita sempre
  (`will-prevent-unload`).
- **Entrar de novo:** o app aprende, quando a pessoa entra, o provedor (`/social/<google|discord>/iniciar`), a conta do
  Google clicada (`data-identifier`, avisada pelo console da página) e o personagem. O 🔑 da aba refaz: `[data-social]` da
  `WinLoginV2` → escolha de conta do Google (ou "Autorizar" no Discord) → cartão do personagem (`.name` da
  `CharSelectV4`) → botão "Entrar em Midgard". Nunca digita senha: se o provedor pedir senha ou código, para e avisa.
  Testado: as 4 contas voltaram sozinhas (18 s a 142 s; agora a conta usa 30 quadros/s enquanto entra).
- 🔑 no canto da barra: entrar sozinho ao abrir o app e quando uma conta cair (no máximo 3 vezes por hora por conta).
  Desligado de fábrica.

## 🌀 Voltar à hunt depois de morrer (27/11/2026)

O jogo leva quem morre para a cidade sozinho (janela "Você morreu", 8 s). Quando a conta volta a ficar viva, o app espera
5 s e clica no **Teleportar até o líder** do painel de grupo do jogo (`PartyHud .ph-ir-ao-lider`, achado no código do
jogo). O resultado vem em `.ph-recado` (`.is-problema` = falhou). Sem grupo ou sendo o líder, o botão não existe e nada
acontece; líder offline (`aria-disabled`, motivo em `data-motivo`) vira aviso. Até 3 tentativas, 20 s entre elas. O
"Reviver" nunca é clicado. Botão 🌀 na barra (ligado de fábrica).

Limite do jogo (visto em 27/11/2026): o teleporte só leva até o líder que está num **mapa de caça** (os da lista do
"Caçar") ou na cidade. Com o líder no Túnel Submarino (5), o jogo responde "o líder está num mapa que não é de caça nem a
cidade: vá até lá pelo caminho de sempre", e o app avisa na primeira recusa.

## 😴 Auto acordar (28/11/2026)

Depois de 30 min parado na cidade, o jogo põe o personagem para dormir: tela preta (div fixa com z-index 2000000, no
quadro) com o título "VOCÊ FOI DORMIR" e o botão "Acordar agora". A sonda marca `sono: 'cidade'` e o app clica no botão
(1 vez por minuto enquanto a tela estiver lá; às vezes o 1º clique não pega). O sono que a pessoa escolhe ("DORMINDO",
ganha EXP dormindo) fica `sono: 'escolhido'` e nunca é tocado. Acordar 4 vezes na mesma hora vira aviso. Botão 😴 na barra.
Testado em 28/11/2026: 3 contas dormindo em Morroc e Amatsu acordaram.

## ⬆ Publicar e atualização automática (28/11/2026)

- Repositório público: `negronesdev/romulti`. Cada versão é um release com 4 arquivos: o zip (quem baixa pela 1ª vez),
  `app.asar` (o código), `app.asar.sig` (assinatura) e `atualizacao.json` (versão, Electron, SHA-256).
- Publicar: subir o `version` do `package.json`, anotar em `NOVIDADES.md` (seção `## <versão>`), fazer o commit e rodar
  `node publicar.js`. Ele empacota, assina, confere a assinatura com a chave pública do app, cria a tag e o release (`gh`).
- Assinatura ed25519 sobre `ROMulti|<versão>|<sha256 do app.asar>`. A **chave privada** fica em
  `Documentos\ROMulti-chave\assinatura-privada.pem`, fora do repositório; sem ela não sai atualização. A pública está
  em `atualizar-assinatura.js`.
- No app (`atualizar.js`, só no empacotado): 1 min depois de abrir e a cada 6 h pergunta ao GitHub o último release;
  se for maior, baixa o `app.asar`, confere a assinatura e grava `resources\app.asar.novo`. Ao fechar, um `.cmd` no
  %TEMP% espera o app sair e troca o arquivo; o botão ⬆ da barra faz isso na hora e reabre. Se o release pedir outro
  Electron, o app só avisa e abre a página para baixar o zip novo.
- 💜 Doação: `doacao.html` (endereço e QR da carteira Solana do PokeMulti; `qrcode.js`, licença MIT).

## 🗳 Voto automático (29/11/2026)

- Quando a sonda vê `votoLiberado`, `votarSozinho` roda `ABRIR_VOTO(pular, fechar=true)` sem trocar a aba (no máximo 1
  tentativa a cada 15 min por conta). A página da plataforma abre numa janela ESCONDIDA na sessão da conta e
  `CONFIRMAR_VOTO` clica: IdleRank "Confirmar voto" → "VOTO CONFIRMADO"; Top Idle "Votar agora" (na 1ª vez de cada
  código do jogo, mais "Autorizar e votar", com o código preenchido pelo jogo) → o botão vira "Volte em 12h/24h".
- O site conta o voto pelo login DELE: se já mostra "Volte em …", aquela plataforma fica de lado o tempo dito, nesta
  conta. Na 1ª vez cada conta precisa entrar no site pela janela de voto (o login fica na sessão da conta).
- Captcha ou login pedido: a janela aparece e vira aviso. O app nunca entra em conta nem resolve captcha.
- Testado em 29/11/2026: IdleRank nas Contas 2, 3 e 4; Top Idle nas Contas 2 e 4.
- Botão direito no 🗳 da aba: a conta sai do voto (`cfg.votoIgnorar`, sem votar sozinho e sem aviso); o 🗳 vira 🚫.

## Fase 3 (do plano)

Alertas de MVP e de carta, copiar perfil do Bot, lembretes, Sniper com teto, Precificador de equipamento (refino e runas).

## 🔧 Manutenção do jogo

Quando 3 contas (ou todas, se forem menos) têm 2 recusas seguidas de entrada em 10 min (`recusada[]`), o app entende que
o servidor está fora (visto na manutenção de 01/12/2026, 8h–10h). Para todas as entradas sem avisar uma por uma, manda
um aviso só, suspende a recarga de "presa no carregamento" e o 🔑 automático, e a cada 5 min recarrega uma conta
(alternando) e tenta entrar (`reentrando[i].teste`, desiste na 1ª recusa). Quando uma entra, as outras são recarregadas
e entram, uma a cada 20 s. Depois de 4 h ainda fora, avisa de novo e continua testando.

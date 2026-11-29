# ROMulti

Até 4 contas do [Ragnarok Classic Idle](https://play.roclassicidle.com.br/) numa janela só, cada uma com o próprio login,
e ferramentas para a caçada. **Grátis e com o código aberto.**

> Programa feito por fã, sem ligação com o Ragnarok Classic Idle. Use por sua conta.

## Baixar

1. Na página de [versões](https://github.com/negronesdev/romulti/releases/latest), baixe o `ROMulti-<versão>-win64.zip`.
2. Descompacte (botão direito › Extrair tudo) e abra o `ROMulti.exe`, dentro da pasta `ROMulti`.
3. Na primeira vez, o Windows pode mostrar "O Windows protegeu o computador": clique em "Mais informações" e em
   "Executar assim mesmo". O programa não tem certificado pago.

Só Windows (64 bits).

## O que ele faz

- **4 contas** em abas, cada uma com sessão separada. Ctrl+1 a 4 troca de conta; ⊞ mostra as 4 juntas.
- **🔑 Entrar sozinho**: aprende como cada conta entrou (Google ou Discord) e entra de novo quando ela cai ou quando o
  app abre. Nunca digita nem guarda senha: se o Google pedir senha ou código, ele para e avisa.
- **📺 Assista e ganhe**: clica em "Assistir" na lista de lives do jogo e deixa a live tocando sem som (precisa da
  Twitch vinculada no jogo).
- **🗳 Voto automático**: quando o jogo libera o voto, vota sozinho no Top Idle e no IdleRank (com o login de cada site guardado na conta). Se o site pedir login ou verificação, mostra a janela e avisa.
- **📊 Painel**: as 4 contas e a **Melhor hunt** (EXP/h e zeny/h por mapa).
- **📡 Radar do Mercado**: itens bem abaixo do preço de costume. A compra é sempre sua.
- **🌀 Voltar à hunt**: depois de morrer, usa o "Teleportar até o líder" do grupo do jogo.
- **😴 Auto acordar**: clica em "Acordar agora" quando o jogo põe o personagem para dormir por ficar parado na cidade.
- **🍃 Ultra leve**: perfil Muito leve e Economia de energia do próprio jogo nas contas fora de vista.
- **🛟 Vigias e 🔔 avisos**: morte, peso alto, conta caída ou parada.

## Atualização automática

O app confere no GitHub se há versão nova (ao abrir e a cada 6 horas), baixa e **confere a assinatura** do código antes
de usar. A versão nova entra quando você fecha o app, ou na hora pelo botão **⬆** da barra. Seus logins e ajustes ficam
em `Documentos\ROMulti-dados` e não são tocados.

## Seus dados

- Os logins e ajustes ficam só no seu PC, em `Documentos\ROMulti-dados`. Não há servidor nosso e nada é enviado para nós.
- O app fala com o jogo, com a Twitch (se você usar as lives) e com o GitHub (para saber se há versão nova).

## 💜 Apoie

O ROMulti é grátis. Se ele te ajuda, você pode doar em **USDT ou SOL, na rede Solana**:

```
xnc21XUrhkQjTRkcxCeCRJSue4qUyQHdkvjqL13Dm5X
```

Envie só pela rede Solana: outra rede não chega a essa carteira. O botão 💜 do app mostra o QR.

## Rodar do código

Precisa do [Node.js](https://nodejs.org). Na pasta do projeto:

```
npm install
npm start
```

Detalhes técnicos (como cada recurso lê o jogo) estão no [LEIA-ME.md](LEIA-ME.md).

## Licença

[MIT](LICENSE)

// O que o app e o publicar.js precisam combinar para a atualização: onde saem as versões, a chave pública que confere a
// assinatura e o texto assinado. Sem Electron aqui, para o publicar.js (Node puro) usar também.
const REPO = 'negronesdev/romulti';
// Par da chave privada que fica só no PC de quem publica (Documentos\ROMulti-chave, fora do repositório)
const CHAVE_PUBLICA = 'MCowBQYDK2VwAyEAXNIND7cbkbGj+CcEmoE4vd+S1pU2OSx/AyIElNnHS6M=';
// O nome do app, a versão e o SHA-256 do app.asar: a versão junto impede que um app.asar velho, assinado de verdade,
// seja servido como "novo"
const mensagemAssinada = (versao, sha) => Buffer.from(`ROMulti|${versao}|${sha}`);
module.exports = { REPO, CHAVE_PUBLICA, mensagemAssinada };

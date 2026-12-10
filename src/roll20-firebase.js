// Le e grava os atributos de um personagem direto no banco de dados do jogo
// (Firebase), usando a sessao do proprio usuario na pagina do editor — o
// mesmo canal que a ficha usa quando a pessoa digita nela. Ver o porque em
// src/t20/plano-atributos.js.
const { ehTelaDeLogin } = require('./navegador');

async function abrirJogo(page, jogo, { timeoutMs = 90000 } = {}) {
  await page.goto(`https://app.roll20.net/editor/setcampaign/${jogo}`, { waitUntil: 'domcontentloaded' });
  if (ehTelaDeLogin(page.url())) throw new Error('A Roll20 pediu login de novo ao abrir o jogo.');
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    const pronto = await page
      .evaluate(() => Boolean(window.campaign_storage_path && window.firebase && window.firebase.apps && window.firebase.apps.length &&
        window.Campaign && window.Campaign.characters && window.Campaign.characters.length))
      .catch(() => false);
    if (pronto) return;
    await page.waitForTimeout(1000);
  }
  throw new Error(`O jogo ${jogo} nao carregou em ${timeoutMs / 1000}s.`);
}

async function lerAtributos(page, personagem) {
  return page.evaluate(async (id) => {
    if (!window.Campaign.characters.get(id)) throw new Error(`O personagem ${id} nao existe neste jogo (ou sua conta nao tem acesso).`);
    const ref = window.firebase.database().ref(`/${window.campaign_storage_path}/char-attribs/char/${id}`);
    const valor = (await ref.once('value')).val() || {};
    return Object.entries(valor).map(([chave, a]) => ({ id: a.id || chave, name: String(a.name ?? ''), current: a.current ?? '', max: a.max ?? '' }));
  }, personagem);
}


// Gera ids no formato do Firebase (cronologicos) usando a propria pagina.
async function gerarIds(page, quantidade) {
  return page.evaluate((n) => Array.from({ length: n }, () => window.firebase.database().ref().push().key), quantidade);
}

// Aplica em lotes (update multi-caminho do Firebase: cada lote e atomico).
async function aplicar(page, personagem, { gravar, apagar }, { tamanhoLote = 150 } = {}) {
  const mudancas = [
    ...gravar.map((a) => [a.id, { name: a.name, current: a.current, max: a.max ?? '', id: a.id }]),
    ...apagar.map((id) => [id, null]),
  ];
  for (let i = 0; i < mudancas.length; i += tamanhoLote) {
    const lote = Object.fromEntries(mudancas.slice(i, i + tamanhoLote));
    await page.evaluate(
      ({ id, lote: l }) => window.firebase.database().ref(`/${window.campaign_storage_path}/char-attribs/char/${id}`).update(l),
      { id: personagem, lote }
    );
  }
  return mudancas.length;
}

module.exports = { abrirJogo, lerAtributos, gerarIds, aplicar };

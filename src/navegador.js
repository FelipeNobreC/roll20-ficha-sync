const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const CHROME_DEBUG_PORT = 9222;
const CHROME_PROFILE_DIR = path.join(os.homedir(), '.roll20-ficha-sync', 'chrome-profile');

// Procura o Chrome (preferido) ou o Edge (fallback — vem instalado por
// padrao no Windows, entao um amigo sem Chrome ainda consegue rodar) nos
// locais mais comuns de cada sistema operacional. Precisa do caminho do
// executavel de verdade (nao da pra usar so `channel: 'chrome'` do
// Playwright aqui) porque o navegador e lancado por fora do Playwright via
// `child_process.spawn`, pra nao herdar a flag --enable-automation que faz
// a Cloudflare bloquear o login (ver comentario em conectarChrome).
function localizarNavegador() {
  const pf = process.env['PROGRAMFILES'] || 'C:/Program Files';
  const pfx86 = process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)';
  const localAppData = process.env['LOCALAPPDATA'] || '';

  const candidatos = [
    // Windows - Chrome
    path.join(pf, 'Google/Chrome/Application/chrome.exe'),
    path.join(pfx86, 'Google/Chrome/Application/chrome.exe'),
    localAppData && path.join(localAppData, 'Google/Chrome/Application/chrome.exe'),
    // Windows - Edge (vem instalado por padrao no Windows 10/11)
    path.join(pfx86, 'Microsoft/Edge/Application/msedge.exe'),
    path.join(pf, 'Microsoft/Edge/Application/msedge.exe'),
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    // Linux
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/opt/google/chrome/chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/microsoft-edge-stable',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ].filter(Boolean);

  const encontrado = candidatos.find((caminho) => fs.existsSync(caminho));
  if (!encontrado) {
    throw new Error(
      'Nao foi possivel encontrar o Google Chrome ou o Microsoft Edge instalado nesta maquina. ' +
        'Instale um dos dois, ou edite a lista de caminhos em localizarNavegador() (src/roll20-updater.js).'
    );
  }
  return encontrado;
}

// Testado ao vivo: app.roll20.net fica atras de um desafio Cloudflare
// ("Executando verificacao de seguranca") que trava a pagina ANTES do
// formulario de login sequer aparecer, e nunca passa quando
// `navigator.webdriver` acusa automacao — verdadeiro em qualquer navegador
// que o Playwright lanca diretamente (chromium.launch), mesmo usando o
// Chrome de verdade, porque o Chrome so liga essa flag com a opcao
// --enable-automation que o Playwright sempre adiciona ao lancar. A saida
// e lancar o Chrome por fora do Playwright (sem essa flag) com uma porta de
// depuracao remota aberta, e so entao CONECTAR o Playwright nele via CDP —
// nesse modo `navigator.webdriver` fica false e a Cloudflare libera a
// pagina normalmente. O perfil fica salvo entre execucoes para nao pedir
// login toda vez (o cookie de sessao/clearance da Cloudflare persiste).
async function conectarChrome() {
  try {
    return await chromium.connectOverCDP(`http://localhost:${CHROME_DEBUG_PORT}`);
  } catch {
    // nenhum Chrome de depuracao rodando ainda nessa porta; lanca um novo
  }

  fs.mkdirSync(CHROME_PROFILE_DIR, { recursive: true });
  const chrome = spawn(
    localizarNavegador(),
    [
      `--remote-debugging-port=${CHROME_DEBUG_PORT}`,
      `--user-data-dir=${CHROME_PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
    { detached: true, stdio: 'ignore' }
  );
  chrome.unref();

  for (let tentativa = 0; tentativa < 20; tentativa++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      return await chromium.connectOverCDP(`http://localhost:${CHROME_DEBUG_PORT}`);
    } catch {
      // Chrome ainda subindo, tenta de novo
    }
  }
  throw new Error('Nao foi possivel conectar ao Chrome de automacao apos varias tentativas.');
}

// Testado ao vivo (dez/2026): a Roll20 trocou /sessions/new por /login, e
// abrir /sessions/new sem estar logado agora redireciona para OUTRO
// endereco — a checagem antiga ("a URL ainda contem /sessions/new?")
// concluia "ja logado" sem estar. Agora a prova e abrir uma pagina que exige
// login (lista de jogos) e ver se ela NAO manda para a tela de login.
const PAGINA_QUE_EXIGE_LOGIN = 'https://app.roll20.net/campaigns/search/';
const ehTelaDeLogin = (url) => {
  const u = new URL(String(url));
  return u.hostname !== 'app.roll20.net' || /^\/(login|sessions\/new|signup)/.test(u.pathname);
};

async function fazerLogin(page) {
  await page.goto(PAGINA_QUE_EXIGE_LOGIN, { waitUntil: 'domcontentloaded' });
  if (!ehTelaDeLogin(page.url())) {
    return; // ja estava logado (perfil persistente reaproveitado de uma execucao anterior)
  }
  // Testado ao vivo: a janela pode abrir atras das outras e a pessoa nem ve
  // que precisa logar. Traz a aba pra frente antes de pedir o login.
  await page.bringToFront().catch(() => {});
  console.log('Faca login manualmente na janela do navegador que abriu (a Roll20 bloqueia login automatizado). Aguardando ate 5 minutos...');
  await page.waitForURL((url) => !ehTelaDeLogin(url), { timeout: 300000 });
  // Confirma de verdade: a pagina que exige login precisa abrir agora.
  await page.goto(PAGINA_QUE_EXIGE_LOGIN, { waitUntil: 'domcontentloaded' });
  if (ehTelaDeLogin(page.url())) {
    throw new Error('O login na Roll20 nao foi concluido.');
  }
}

// Testado ao vivo (D&D): a pagina do personagem carrega varios iframes alem
// da ficha em si (pixel de rastreamento do doubleclick, widgets do Stripe) —
// pegar "o primeiro iframe da pagina" pega um desses por acidente. A ficha
// e uma SPA que demora ~10-15s pra montar o formulario, entao o sinal de
// "carregou" e um campo de verdade (attr_character_name) visivel dentro do
// frame. Em vez de depender do src do iframe (que muda de sistema pra
// sistema: ogl5e, tormenta20...), procura em todos os frames o que tiver
// esse campo — funciona igual pra qualquer ficha "legacy" do Roll20.
//
// Testado ao vivo (T20, dez/2026): o link "popout" da ficha
// (/editor/character/<jogo>/<personagem>/true?popout=true) nao funciona
// aberto direto — sem o jogo aberto responde "sua sessao expirou", e mesmo
// com o jogo aberto fica em branco (o popout depende da janela do jogo que o
// abriu). O que funciona: entrar no jogo (/editor/setcampaign/<jogo>) e
// abrir a ficha DENTRO do editor, como o clique no Diario faz. A ficha vira
// um iframe /editor/character/<jogo>/<personagem>/...?popout=false.
function idsDoLinkDoEditor(characterUrl) {
  const m = /\/editor\/character\/(\d+)\/([^/?#]+)/.exec(new URL(characterUrl).pathname);
  return m ? { jogo: m[1], personagem: m[2] } : null;
}

async function abrirFichaNoEditor(page, { jogo, personagem }, timeoutMs) {
  await page.goto(`https://app.roll20.net/editor/setcampaign/${jogo}`, { waitUntil: 'domcontentloaded' });
  if (ehTelaDeLogin(page.url())) throw new Error('A Roll20 pediu login de novo ao abrir o jogo.');

  const limite = Date.now() + timeoutMs;
  let aberto = false;
  while (Date.now() < limite) {
    if (!aberto) {
      const estado = await page
        .evaluate((id) => {
          const campanha = window.Campaign;
          if (!campanha || !campanha.characters || !campanha.characters.length) return 'carregando';
          const c = campanha.characters.get(id);
          if (!c) return 'nao-existe';
          if (!c.view || !c.view.showDialog) return 'carregando';
          c.view.showDialog();
          return 'aberto';
        }, personagem)
        .catch(() => 'carregando');
      if (estado === 'nao-existe') {
        throw new Error(`O personagem ${personagem} nao existe no jogo ${jogo} (ou sua conta nao tem acesso a ele).`);
      }
      aberto = estado === 'aberto';
    } else {
      const frame = page.frames().find((f) => f.url().includes(`/editor/character/${jogo}/${personagem}`));
      if (frame && (await frame.locator('[name="attr_character_name"]:visible').count().catch(() => 0))) {
        // A ficha monta as secoes repetitivas e roda os sheet workers depois
        // dos campos simples; espera um pouco antes de mexer.
        await page.waitForTimeout(3000);
        return frame;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`A ficha do personagem nao abriu dentro do jogo em ${timeoutMs / 1000}s.`);
}

async function abrirFicha(page, characterUrl, { timeoutMs = 120000 } = {}) {
  const ids = idsDoLinkDoEditor(characterUrl);
  if (ids) return abrirFichaNoEditor(page, ids, timeoutMs);

  await page.goto(characterUrl, { waitUntil: 'domcontentloaded' });
  const acessoNegado = page.locator('text=/not authorized|acesso negado|sess[aã]o expirou|session.*expired/i');

  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    if (await acessoNegado.count().catch(() => 0)) {
      throw new Error(`Nao foi possivel abrir a ficha em ${characterUrl}: ${(await acessoNegado.first().innerText()).slice(0, 120)}`);
    }
    // Inclui o frame principal: no link "popout" a ficha pode nao estar num iframe.
    for (const frame of page.frames()) {
      const campo = frame.locator('[name="attr_character_name"]:visible');
      if (await campo.count().catch(() => 0)) {
        return frame;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`A ficha do personagem nao carregou em ${timeoutMs / 1000}s (campo attr_character_name nao apareceu).`);
}

module.exports = { conectarChrome, fazerLogin, abrirFicha, ehTelaDeLogin, idsDoLinkDoEditor };

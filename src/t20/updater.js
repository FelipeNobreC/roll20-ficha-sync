// Escrita/leitura na ficha "Tormenta20" do Roll20 (Jogo do Ano e classica).
//
// Estrategia: toda busca de elemento roda DENTRO do iframe da ficha (via
// evaluate), porque precisa de regras que um seletor CSS sozinho nao
// expressa (visivel, fora de secao repetitiva, linha com tal nome). O
// elemento encontrado recebe uma marca temporaria (data-r20sync) e a
// escrita de texto e feita pelo Playwright nessa marca (fill + blur gera os
// eventos de teclado/foco reais que disparam o autosave da Roll20). Select e
// checkbox sao alterados via JS + evento "change" — na ficha de D&D o
// clique/selectOption do Playwright se mostrou nao confiavel (ver ../dnd5e).
const MARCA = 'data-r20sync';
const PAUSA_ENTRE_CAMPOS_MS = 250;

const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Roda no navegador. Acha o elemento da instrucao e marca com MARCA.
// Retorna uma descricao do problema (string) ou null se achou.
function marcarElementoNoNavegador({ instrucao, marca }) {
  document.querySelectorAll(`[${marca}]`).forEach((el) => el.removeAttribute(marca));
  const visivel = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const nome = `attr_${instrucao.attr}`;
  const editavel = (el) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) && el.type !== 'hidden';
  const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

  let escopo = document;
  if (instrucao.secao) {
    const containers = [...document.querySelectorAll(`.repcontainer[data-groupname="${instrucao.secao}"]`)];
    const container = containers.find(visivel) || containers[0];
    if (!container) return `secao ${instrucao.secao} nao encontrada na ficha`;
    const linhas = [...container.querySelectorAll(':scope > .repitem')];
    const linha = linhas.find((l) => {
      const chave = l.querySelector(`[name="attr_${instrucao.chaveAttr}"]`);
      return chave && normalizar(chave.value ?? chave.textContent) === normalizar(instrucao.chaveValor);
    });
    if (!linha) return 'LINHA_NAO_EXISTE';
    escopo = linha;
  }

  const candidatos = [...escopo.querySelectorAll(`[name="${nome}"]`)].filter(editavel);
  // Fora de secao repetitiva, ignora campos de mesmo nome DENTRO de linhas
  // repetitivas (ex.: attr_proficiencias existe no topo e em cada ataque).
  const filtrados = instrucao.secao ? candidatos : candidatos.filter((el) => !el.closest('.repitem, fieldset'));
  const alvo = filtrados.find(visivel) || filtrados[0];
  if (!alvo) return `campo ${nome} nao encontrado na ficha`;
  if (alvo.disabled) return `campo ${nome} e calculado pela ficha (desabilitado)`;
  alvo.setAttribute(marca, '1');
  return null;
}

// Roda no navegador: cria uma linha nova na secao repetitiva.
function adicionarLinhaNoNavegador({ secao }) {
  const visivel = (el) => el.getClientRects().length > 0;
  const containers = [...document.querySelectorAll(`.repcontainer[data-groupname="${secao}"]`)];
  const container = containers.find(visivel) || containers[0];
  if (!container) return { erro: `secao ${secao} nao encontrada na ficha` };
  // O botao "+Add" fica num .repcontrol IRMAO do .repcontainer (igual na
  // ficha de D&D); procura o mais proximo depois do container.
  let irmao = container.nextElementSibling;
  while (irmao && !(irmao.matches('.repcontrol') && irmao.getAttribute('data-groupname') === secao)) {
    irmao = irmao.nextElementSibling;
  }
  const botao = irmao && irmao.querySelector('.repcontrol_add');
  if (!botao) return { erro: `botao de adicionar linha em ${secao} nao encontrado` };
  const antes = container.querySelectorAll(':scope > .repitem').length;
  botao.click();
  return { antes };
}

function contarLinhasNoNavegador({ secao }) {
  const visivel = (el) => el.getClientRects().length > 0;
  const containers = [...document.querySelectorAll(`.repcontainer[data-groupname="${secao}"]`)];
  const container = containers.find(visivel) || containers[0];
  return container ? container.querySelectorAll(':scope > .repitem').length : -1;
}

// Marca o campo-chave (nome) da ULTIMA linha da secao (a recem-criada).
function marcarChaveDaUltimaLinhaNoNavegador({ secao, chaveAttr, marca }) {
  document.querySelectorAll(`[${marca}]`).forEach((el) => el.removeAttribute(marca));
  const visivel = (el) => el.getClientRects().length > 0;
  const containers = [...document.querySelectorAll(`.repcontainer[data-groupname="${secao}"]`)];
  const container = containers.find(visivel) || containers[0];
  const linhas = container ? [...container.querySelectorAll(':scope > .repitem')] : [];
  const ultima = linhas[linhas.length - 1];
  const campo = ultima && ultima.querySelector(`[name="attr_${chaveAttr}"]`);
  if (!campo) return false;
  campo.setAttribute(marca, '1');
  return true;
}

function aplicarValorNoNavegador({ marca, tipo, valor }) {
  const el = document.querySelector(`[${marca}]`);
  if (!el) return 'elemento marcado sumiu';
  const disparar = () => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  if (tipo === 'checkbox') {
    if (el.checked !== Boolean(valor)) el.click();
    return null;
  }
  if (tipo === 'select' || tipo === 'select-rotulo') {
    const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\*/g, '').trim().toUpperCase();
    const opcao = [...el.options].find((o) => (tipo === 'select' ? o.value === String(valor) : normalizar(o.textContent) === normalizar(valor)));
    if (!opcao) return `opcao "${valor}" nao existe em ${el.name} (opcoes: ${[...el.options].map((o) => o.textContent.trim()).join(', ')})`;
    el.value = opcao.value;
    disparar();
    return null;
  }
  return `tipo de instrucao desconhecido: ${tipo}`;
}

function lerValorNoNavegador({ marca, tipo }) {
  const el = document.querySelector(`[${marca}]`);
  if (!el) return null;
  if (el.type === 'checkbox') return el.checked;
  if (tipo === 'select-rotulo') {
    const opcao = el.options[el.selectedIndex];
    return opcao ? opcao.textContent.replace(/\*/g, '').trim() : '';
  }
  return el.value;
}

async function marcar(fichaFrame, instrucao) {
  return fichaFrame.evaluate(marcarElementoNoNavegador, { instrucao, marca: MARCA });
}

// Roda no navegador: se o campo marcado esta escondido dentro de um painel
// recolhivel, marca o checkbox de interface que abre o painel.
function abrirPainelEscondidoNoNavegador({ marca }) {
  const alvo = document.querySelector(`[${marca}]`);
  if (!alvo || alvo.getClientRects().length) return false;
  for (let el = alvo.parentElement; el; el = el.parentElement) {
    const botao = [...el.children].find((c) => c.matches('input[type="checkbox"].hiddencheckbox') && !c.checked);
    if (botao) {
      botao.click();
      return true;
    }
  }
  return false;
}

async function garantirLinha(page, fichaFrame, instrucao) {
  const problema = await marcar(fichaFrame, instrucao);
  if (problema !== 'LINHA_NAO_EXISTE') return problema;

  const { erro, antes } = await fichaFrame.evaluate(adicionarLinhaNoNavegador, { secao: instrucao.secao });
  if (erro) return erro;
  const limite = Date.now() + 10000;
  while ((await fichaFrame.evaluate(contarLinhasNoNavegador, { secao: instrucao.secao })) <= antes) {
    if (Date.now() > limite) return `a linha nova em ${instrucao.secao} nao apareceu`;
    await pausa(200);
  }
  await pausa(300);
  const achou = await fichaFrame.evaluate(marcarChaveDaUltimaLinhaNoNavegador, {
    secao: instrucao.secao,
    chaveAttr: instrucao.chaveAttr,
    marca: MARCA,
  });
  if (!achou) return `campo ${instrucao.chaveAttr} nao encontrado na linha nova de ${instrucao.secao}`;
  const campo = fichaFrame.locator(`[${MARCA}]`);
  await campo.fill(String(instrucao.chaveValor));
  await campo.blur();
  await pausa(PAUSA_ENTRE_CAMPOS_MS);
  return marcar(fichaFrame, instrucao);
}

async function escreverCampo(page, fichaFrame, instrucao) {
  const problema = instrucao.secao ? await garantirLinha(page, fichaFrame, instrucao) : await marcar(fichaFrame, instrucao);
  if (problema) throw new Error(problema === 'LINHA_NAO_EXISTE' ? 'linha nao encontrada' : problema);

  if (instrucao.tipo === 'text') {
    // Testado ao vivo (ficha classica): tipo de dano e alcance do ataque
    // ficam num painel "mais informacoes" recolhido (checkbox .hiddencheckbox
    // sem nome, so de interface). Campo escondido nao aceita digitacao, e
    // valor posto via JS nao e salvo — entao abre o painel antes.
    await fichaFrame.evaluate(abrirPainelEscondidoNoNavegador, { marca: MARCA });
    const campo = fichaFrame.locator(`[${MARCA}]`);
    await campo.fill(String(instrucao.valor));
    await campo.blur(); // a Roll20 salva no blur/change
  } else {
    const erro = await fichaFrame.evaluate(aplicarValorNoNavegador, { marca: MARCA, tipo: instrucao.tipo, valor: instrucao.valor });
    if (erro) throw new Error(erro);
  }
  // Escrever muitos campos sem pausa faz autosaves se perderem (visto ao
  // vivo na ficha de D&D); a pausa curta da tempo de cada um chegar.
  await pausa(PAUSA_ENTRE_CAMPOS_MS);
}

// A ficha tem abas no topo (personagem / ameaca / dominio...), escolhidas
// pelo radio attr_cstype. Os campos do personagem ficam na aba 0.
async function irParaAbaPersonagem(page, fichaFrame) {
  const mudou = await fichaFrame.evaluate(() => {
    const radio = document.querySelector('input[name="attr_cstype"][value="0"]');
    if (radio && !radio.checked) {
      radio.click();
      return true;
    }
    return false;
  });
  if (mudou) await page.waitForTimeout(800);
}

async function estadoInicial() {
  return {};
}

// Testado ao vivo: no meio de uma sincronizacao longa a janela da ficha
// pode ser fechada/recriada pelo Roll20 (ex.: a mesma conta com o jogo
// aberto em outra aba). Dai em diante tudo falha com "Frame was detached" e
// nada mais e salvo. Com "reabrir", a ficha e aberta de novo e o campo e
// tentado mais uma vez.
const framePerdido = (erro) => /detached|Target closed|has been closed/i.test(erro.message);

async function sincronizar(page, fichaFrame, instrucoes, { reabrir } = {}) {
  const escritos = [];
  const pulados = [];
  await irParaAbaPersonagem(page, fichaFrame);
  for (const instrucao of instrucoes) {
    for (let tentativa = 1; ; tentativa++) {
      try {
        if (fichaFrame.isDetached()) throw new Error('Frame was detached');
        await escreverCampo(page, fichaFrame, instrucao);
        escritos.push(instrucao);
        break;
      } catch (erro) {
        if (reabrir && framePerdido(erro) && tentativa <= 2) {
          console.log('A janela da ficha fechou no meio da escrita; reabrindo...');
          fichaFrame = await reabrir();
          await irParaAbaPersonagem(page, fichaFrame);
          continue;
        }
        pulados.push({ ...instrucao, motivo: erro.message.split('\n')[0] });
        break;
      }
    }
  }
  return { escritos, pulados };
}

async function lerCampo(page, fichaFrame, estado, instrucao) {
  if (!estado.abaOk) {
    await irParaAbaPersonagem(page, fichaFrame);
    estado.abaOk = true;
  }
  const problema = await marcar(fichaFrame, instrucao);
  if (problema && problema !== `campo attr_${instrucao.attr} e calculado pela ficha (desabilitado)`) {
    throw new Error(problema === 'LINHA_NAO_EXISTE' ? 'linha nao encontrada depois de recarregar' : problema);
  }
  const lido = await fichaFrame.evaluate(lerValorNoNavegador, { marca: MARCA, tipo: instrucao.tipo });
  // Rotulo de opcao: compara sem acento/caixa ("Médio" == "MEDIO").
  if (instrucao.tipo === 'select-rotulo' && typeof lido === 'string') {
    const n = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    return n(lido) === n(String(instrucao.valor)) ? instrucao.valor : lido;
  }
  return lido;
}

module.exports = { sincronizar, estadoInicial, lerCampo };

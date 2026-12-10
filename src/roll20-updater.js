const { conectarChrome, fazerLogin, abrirFicha, idsDoLinkDoEditor } = require('./navegador');

// Compara o valor pedido com o lido de volta da ficha. Numeros comparam
// como numero ("+2" == "2", "09" == "9"); texto ignora espacos nas pontas
// e quebras de linha \r\n vs \n (textarea do navegador normaliza).
function valoresIguais(instrucao, lido) {
  if (instrucao.tipo === 'checkbox') {
    return Boolean(lido) === Boolean(instrucao.valor);
  }
  const normalizar = (v) => String(v ?? '').replace(/\r\n/g, '\n').trim();
  const a = normalizar(instrucao.valor);
  const b = normalizar(lido);
  if (a === b) return true;
  const numA = Number(a.replace(/^\+/, ''));
  const numB = Number(b.replace(/^\+/, ''));
  return a !== '' && b !== '' && !Number.isNaN(numA) && !Number.isNaN(numB) && numA === numB;
}

// Verificacao pos-sincronizacao: o autosave da Roll20 as vezes perde
// valores (o campo parece preenchido mas nao chega no servidor). Recarregar
// a pagina e ler cada campo de novo mostra o que realmente ficou salvo.
async function verificarEscritos(page, characterUrl, updater, escritos) {
  const fichaFrame = await abrirFicha(page, characterUrl);
  // A ficha monta as secoes repetitivas (armas, poderes...) depois dos
  // campos simples; espera um pouco antes de ler.
  await page.waitForTimeout(3000);
  const estado = await updater.estadoInicial(fichaFrame);
  const naoConfirmados = [];
  for (const instrucao of escritos) {
    try {
      const lido = await updater.lerCampo(page, fichaFrame, estado, instrucao);
      if (!valoresIguais(instrucao, lido)) {
        naoConfirmados.push({ ...instrucao, lido });
      }
    } catch (erro) {
      naoConfirmados.push({ ...instrucao, lido: undefined, motivo: erro.message });
    }
  }
  return naoConfirmados;
}

// Passe "campos" (do PDF) para o mapeamento poder se adaptar a variante da
// ficha encontrada no Roll20; "instrucoes" prontas tambem sao aceitas.
async function atualizarFicha(opcoes) {
  // T20 com link do editor do jogo: grava direto nos atributos (ver
  // src/t20/plano-atributos.js para o porque).
  if (opcoes.sistema.planejarAtributos && opcoes.campos && idsDoLinkDoEditor(opcoes.characterUrl)) {
    return atualizarViaAtributos(opcoes);
  }
  return atualizarPelaFicha(opcoes);
}

async function atualizarViaAtributos({ characterUrl, sistema, campos, simular = false, apagarSobras = false }) {
  const firebase = require('./roll20-firebase');
  const { jogo, personagem } = idsDoLinkDoEditor(characterUrl);
  const browser = await conectarChrome();
  let page;
  try {
    const context = browser.contexts()[0] || (await browser.newContext());
    page = await context.newPage();
    await fazerLogin(page);

    // Testado ao vivo: abrir a ficha nessa janela faz a propria ficha
    // recriar ~12 campos calculados (ela nao enxerga os que ja existem).
    // Entao a versao da ficha e descoberta pelos atributos que o personagem
    // ja tem; so abre a ficha quando nao da para saber (personagem novo).
    await firebase.abrirJogo(page, jogo);
    let existentes = await firebase.lerAtributos(page, personagem);
    let variante = sistema.varianteDosAtributos ? sistema.varianteDosAtributos(existentes) : undefined;
    if (!variante) {
      const fichaFrame = await abrirFicha(page, characterUrl);
      if (!(await fichaFrame.locator(sistema.assinaturaRoll20).count())) {
        throw new Error(`O personagem em ${characterUrl} nao usa a ficha "${sistema.fichaRoll20}" do Roll20.`);
      }
      variante = sistema.detectarVariante ? await sistema.detectarVariante(fichaFrame) : undefined;
      // Recarrega o jogo SEM a ficha aberta e le de novo.
      await firebase.abrirJogo(page, jogo);
      await page.waitForTimeout(3000);
      existentes = await firebase.lerAtributos(page, personagem);
    }
    console.log(`Versao da ficha no Roll20: ${variante}`);
    const instrucoes = sistema.buildMapping(campos, { variante });
    const ids = await firebase.gerarIds(page, instrucoes.length * 2 + 50);
    const plano = sistema.planejarAtributos({ existentes, instrucoes, novoId: () => ids.shift() });
    if (apagarSobras) {
      for (const linha of plano.linhasNaoUsadas) plano.apagar.push(...linha.ids);
    }
    const relatorio = {
      escritos: instrucoes,
      pulados: [],
      naoConfirmados: null,
      atributos: { antes: existentes.length, gravar: plano.gravar.length, apagar: plano.apagar.length, linhasNaoUsadas: plano.linhasNaoUsadas, apagouSobras: apagarSobras, simulado: simular },
    };
    if (simular) return relatorio;

    await firebase.aplicar(page, personagem, plano);
    await page.waitForTimeout(2000);
    const depois = await firebase.lerAtributos(page, personagem);
    relatorio.atributos.depois = depois.length;
    relatorio.naoConfirmados = require('./t20/plano-atributos')
      .conferir(depois, plano.desejados)
      .map((p) => ({ attr: p.name, valor: p.esperado, lido: p.lido, motivo: p.motivo }));
    return relatorio;
  } finally {
    if (page) await page.close().catch(() => {});
    await browser.close();
  }
}

async function atualizarPelaFicha({ characterUrl, sistema, campos, instrucoes, verificar = true }) {
  const updater = sistema.updater();
  const browser = await conectarChrome();
  let page;

  try {
    const context = browser.contexts()[0] || (await browser.newContext());
    page = await context.newPage();
    await fazerLogin(page);
    const fichaFrame = await abrirFicha(page, characterUrl);

    // Protege contra escrever uma ficha de D&D num personagem de Tormenta
    // (ou vice-versa): os nomes de campo sao diferentes e o resultado seria
    // uma ficha meio preenchida com lixo.
    if (!(await fichaFrame.locator(sistema.assinaturaRoll20).count())) {
      throw new Error(
        `O personagem em ${characterUrl} nao usa a ficha "${sistema.fichaRoll20}" do Roll20. ` +
          `Confira o sistema escolhido (${sistema.nome}) e a URL do personagem.`
      );
    }

    if (campos) {
      const variante = sistema.detectarVariante ? await sistema.detectarVariante(fichaFrame) : undefined;
      if (variante) console.log(`Versao da ficha no Roll20: ${variante}`);
      instrucoes = sistema.buildMapping(campos, { variante });
    }

    const { escritos, pulados } = await updater.sincronizar(page, fichaFrame, instrucoes, {
      reabrir: () => abrirFicha(page, characterUrl),
    });

    let naoConfirmados = null;
    if (verificar && escritos.length) {
      console.log('Conferindo o que ficou salvo (recarregando a ficha)...');
      // Da tempo do ultimo autosave chegar no servidor antes de recarregar.
      await page.waitForTimeout(3000);
      naoConfirmados = await verificarEscritos(page, characterUrl, updater, escritos);
    }

    return { escritos, pulados, naoConfirmados };
  } finally {
    // Fecha so a aba que abrimos, nao o Chrome inteiro — e o navegador
    // persistente do usuario (perfil salvo entre execucoes).
    if (page) await page.close().catch(() => {});
    await browser.close();
  }
}

module.exports = { atualizarFicha, valoresIguais };

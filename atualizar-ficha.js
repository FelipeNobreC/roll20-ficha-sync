#!/usr/bin/env node
const path = require('node:path');
const { readPdfFields } = require('./src/pdf-fields');
const { obterSistema, detectarSistema } = require('./src/sistemas');

const USO =
  'Uso: node atualizar-ficha.js <pdf> [--sistema dnd5e|t20] [--url URL_DO_PERSONAGEM] [--config caminho] [--dry-run [--ficha jda|classica]] [--sem-verificar] [--simular] [--apagar-sobras]';

function parseArgs(argv) {
  const args = { pdf: null, config: 'config.json', dryRun: false, sistema: null, url: null, verificar: true };
  const resto = [...argv];
  const valorDe = (flag) => {
    const valor = resto.shift();
    if (valor === undefined || valor.startsWith('--')) throw new Error(`${flag} precisa de um valor. ${USO}`);
    return valor;
  };
  while (resto.length) {
    const atual = resto.shift();
    if (atual === '--config') args.config = valorDe('--config');
    else if (atual === '--sistema') args.sistema = valorDe('--sistema');
    else if (atual === '--url') args.url = valorDe('--url');
    else if (atual === '--dry-run') args.dryRun = true;
    else if (atual === '--sem-verificar') args.verificar = false;
    else if (atual === '--simular') args.simular = true; // le o personagem e mostra o plano, sem gravar
    else if (atual === '--apagar-sobras') args.apagarSobras = true;
    else if (atual === '--ficha') args.ficha = valorDe('--ficha'); // so para o dry-run: jda | classica
    else if (!args.pdf) args.pdf = atual;
    else throw new Error(`Argumento inesperado: ${atual}`);
  }
  if (!args.pdf) throw new Error(USO);
  return args;
}

// O sistema escolhido (--sistema) precisa bater com o PDF: um PDF de D&D
// lido como Tormenta (ou vice-versa) geraria zero instrucoes uteis — ou
// pior, poucas e erradas. Sem --sistema, detecta pelo proprio PDF.
function escolherSistema(nomePedido, campos) {
  const detectado = detectarSistema(campos);
  if (!nomePedido) {
    if (!detectado) {
      throw new Error('Nao reconheci o PDF como ficha de D&D 5e nem de Tormenta 20. Informe --sistema dnd5e ou --sistema t20.');
    }
    return detectado;
  }
  const pedido = obterSistema(nomePedido);
  if (detectado && detectado.id !== pedido.id) {
    throw new Error(
      `Voce escolheu ${pedido.nome}, mas o PDF parece ser uma ficha de ${detectado.nome}. Confira o sistema ou o arquivo.`
    );
  }
  return pedido;
}

function descreverLocal(instrucao) {
  if (instrucao.linhaArma !== undefined) return ` (arma ${instrucao.linhaArma + 1})`;
  if (instrucao.secao) return ` (${instrucao.secao}: ${instrucao.chaveValor})`;
  return '';
}

function imprimirInstrucoes(sistema, instrucoes) {
  console.log(`Sistema: ${sistema.nome} — ${instrucoes.length} campos (dry-run, nenhum navegador foi aberto)`);
  for (const instrucao of instrucoes) {
    console.log(`  attr_${instrucao.attr}${descreverLocal(instrucao)} [${instrucao.tipo}] -> ${JSON.stringify(instrucao.valor)}`);
  }
}

let emSincronizacaoReal = false;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const campos = await readPdfFields(args.pdf);
  const sistema = escolherSistema(args.sistema, campos);
  const instrucoes = sistema.buildMapping(campos, args.ficha ? { variante: args.ficha } : undefined);

  if (args.dryRun) {
    imprimirInstrucoes(sistema, instrucoes);
    return;
  }

  const { resolverUrlPersonagem } = require('./src/config');
  const characterUrl = resolverUrlPersonagem({ url: args.url, caminhoConfig: path.resolve(args.config) });

  // So a partir daqui um erro justifica popup — antes disso e so uso
  // errado do CLI (caminho de PDF errado, etc.), sem navegador aberto.
  emSincronizacaoReal = true;

  // Import tardio: so carrega o Playwright quando de fato vai abrir o navegador.
  const { atualizarFicha } = require('./src/roll20-updater');
  const { notificarConclusao } = require('./src/notificar');

  const inicio = Date.now();
  console.log(`Sincronizando ficha de ${sistema.nome}... (pode levar alguns minutos, acompanhe a janela do navegador)`);
  const relatorio = await atualizarFicha({ characterUrl, sistema, campos, verificar: args.verificar, simular: args.simular, apagarSobras: args.apagarSobras });
  const duracaoSegundos = ((Date.now() - inicio) / 1000).toFixed(1);

  console.log('');
  console.log('=== SINCRONIZACAO CONCLUIDA ===');
  console.log(`Tempo: ${duracaoSegundos}s`);
  console.log(`Campos escritos: ${relatorio.escritos.length}`);
  console.log(`Campos pulados: ${relatorio.pulados.length}`);
  for (const pulado of relatorio.pulados) {
    console.log(`  - attr_${pulado.attr}${descreverLocal(pulado)}: ${pulado.motivo}`);
  }
  if (relatorio.atributos) {
    const at = relatorio.atributos;
    console.log(`Atributos no personagem: ${at.antes} antes${at.depois !== undefined ? `, ${at.depois} depois` : ''}`);
    console.log(`${at.simulado ? 'Seriam gravados' : 'Gravados'}: ${at.gravar} | ${at.simulado ? 'seriam apagados' : 'apagados'} (copias repetidas${at.apagouSobras ? ' e sobras' : ''}): ${at.apagar}`);
    if (at.linhasNaoUsadas.length) {
      console.log(`Linhas que ja existiam e nao vieram do PDF (${at.apagouSobras ? 'APAGADAS' : 'mantidas; use --apagar-sobras para apagar'}):`);
      for (const l of at.linhasNaoUsadas) console.log(`  - ${l.secao}: ${l.nome}`);
    }
    if (at.simulado) console.log('SIMULACAO: nada foi gravado.');
  }
  if (relatorio.naoConfirmados) {
    console.log(`Campos que NAO ficaram salvos depois de recarregar: ${relatorio.naoConfirmados.length}`);
    for (const falha of relatorio.naoConfirmados) {
      const lido = falha.motivo ? `erro ao ler: ${falha.motivo}` : `ficha mostra ${JSON.stringify(falha.lido)}`;
      console.log(`  - attr_${falha.attr}${descreverLocal(falha)}: esperado ${JSON.stringify(falha.valor)}, ${lido}`);
    }
  }

  const resumoVerificacao = relatorio.naoConfirmados
    ? relatorio.naoConfirmados.length
      ? `\nATENCAO: ${relatorio.naoConfirmados.length} campos nao ficaram salvos (veja o terminal).`
      : '\nTodos os campos conferidos depois de recarregar.'
    : '';
  notificarConclusao(
    `Sincronizacao concluida em ${duracaoSegundos}s.\n${relatorio.escritos.length} campos escritos, ${relatorio.pulados.length} pulados.${resumoVerificacao}`
  );
  if (relatorio.naoConfirmados && relatorio.naoConfirmados.length) process.exitCode = 2;
}

main().catch((erro) => {
  console.error('Erro:', erro.message);
  if (emSincronizacaoReal) {
    try {
      require('./src/notificar').notificarConclusao(`Erro na sincronizacao: ${erro.message}`);
    } catch {
      // notificacao e so uma conveniencia
    }
  }
  process.exit(1);
});

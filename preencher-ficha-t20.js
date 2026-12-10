#!/usr/bin/env node
// Passo 1 do fluxo de Tormenta 20: transforma os dados de um personagem
// (JSON, ver fichas/t20/) na ficha editavel oficial preenchida. Depois:
//   node atualizar-ficha.js <pdf gerado> --sistema t20 --url <personagem no Roll20>
const fs = require('node:fs');
const path = require('node:path');
const { preencherFichaT20 } = require('./src/t20/preencher-pdf');

const MODELO_PADRAO = path.join(__dirname, 'modelos', 'T20 - Ficha Editável.pdf');
const USO = 'Uso: node preencher-ficha-t20.js <dados.json> [--saida ficha.pdf] [--modelo "T20 - Ficha Editável.pdf"]';

function parseArgs(argv) {
  const args = { dados: null, saida: null, modelo: MODELO_PADRAO };
  const resto = [...argv];
  while (resto.length) {
    const atual = resto.shift();
    if (atual === '--saida') args.saida = resto.shift();
    else if (atual === '--modelo') args.modelo = resto.shift();
    else if (!args.dados) args.dados = atual;
    else throw new Error(`Argumento inesperado: ${atual}\n${USO}`);
  }
  if (!args.dados) throw new Error(USO);
  if (!args.saida) args.saida = args.dados.replace(/\.json$/i, '') + '.pdf';
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.modelo)) {
    throw new Error(
      `Ficha editavel de T20 nao encontrada em "${args.modelo}". Baixe a "T20 - Ficha Editável.pdf" da Jambô e coloque nessa pasta, ou passe --modelo.`
    );
  }
  const dados = JSON.parse(fs.readFileSync(args.dados, 'utf8'));
  const { bytes, avisos } = await preencherFichaT20(args.modelo, dados);
  fs.writeFileSync(args.saida, bytes);
  console.log(`Ficha de ${dados.nome} gravada em ${args.saida}`);
  for (const aviso of avisos) console.log(`  AVISO: ${aviso}`);
}

main().catch((erro) => {
  console.error('Erro:', erro.message);
  process.exit(1);
});

// Registro dos sistemas de jogo suportados. Cada sistema sabe:
// - reconhecer o PDF editavel dele (pelos nomes dos campos do formulario);
// - transformar os campos do PDF em instrucoes de escrita no Roll20;
// - reconhecer a ficha certa ja aberta no Roll20 (um campo que so existe nela);
// - escrever/ler os campos na ficha do Roll20 (modulo "updater", carregado
//   tarde porque puxa o Playwright).
const SISTEMAS = {
  dnd5e: {
    id: 'dnd5e',
    nome: 'D&D 5e',
    fichaRoll20: 'D&D 5E by Roll20 (OGL)',
    reconhecePdf: (campos) => 'ProficienciesLang' in campos || 'HDTotal' in campos,
    // attr_hit_dice so existe na ficha OGL de D&D 5e.
    assinaturaRoll20: '[name="attr_hit_dice"]',
    buildMapping: (campos) => require('./dnd5e/mapping').buildMapping(campos),
    updater: () => require('./dnd5e/updater'),
  },
  t20: {
    id: 't20',
    nome: 'Tormenta 20',
    fichaRoll20: 'Tormenta20 (Jogo do Ano ou a versao classica)',
    reconhecePdf: (campos) => 'SeleAtribAcro' in campos || 'Mar Trei acro' in campos,
    // attr_trace (raca) e attr_torigin (origem) so existem na ficha de T20.
    assinaturaRoll20: '[name="attr_torigin"]',
    buildMapping: (campos, opcoes) => require('./t20/mapping').buildMapping(campos, opcoes),
    // So a ficha classica tem o select "Somar Destreza na Defesa".
    detectarVariante: async (fichaFrame) =>
      (await fichaFrame.locator('[name="attr_defesadestreza"]').count()) ? 'classica' : 'jda',
    updater: () => require('./t20/updater'),
    // So a versao classica foi conferida ao vivo gravando direto nos atributos.
    planejarAtributos: (args) => require('./t20/plano-atributos').planejar(args),
    // Campos que so existem numa das versoes; tambem confirmam que e T20.
    varianteDosAtributos: (atributos) => {
      const nomes = new Set(atributos.map((a) => a.name.toLowerCase()));
      if (nomes.has('defesadestreza')) return 'classica';
      if (nomes.has('defesaatributo') || nomes.has('modatributodefesa')) return 'jda';
      return undefined;
    },
  },
};

const APELIDOS = {
  dnd: 'dnd5e',
  dnd5e: 'dnd5e',
  '5e': 'dnd5e',
  1: 'dnd5e',
  t20: 't20',
  tormenta: 't20',
  tormenta20: 't20',
  2: 't20',
};

function obterSistema(nome) {
  const id = APELIDOS[String(nome || '').toLowerCase().replace(/[^a-z0-9]/g, '')];
  if (!id) {
    throw new Error(`Sistema desconhecido: "${nome}". Use "dnd5e" (D&D 5e) ou "t20" (Tormenta 20).`);
  }
  return SISTEMAS[id];
}

function detectarSistema(campos) {
  return Object.values(SISTEMAS).find((s) => s.reconhecePdf(campos)) || null;
}

module.exports = { SISTEMAS, obterSistema, detectarSistema };

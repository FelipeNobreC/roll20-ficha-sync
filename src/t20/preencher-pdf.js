// Preenche a "T20 - Ficha Editável.pdf" (Jambô) a partir de um JSON com os
// dados do personagem (formato: ver fichas/t20/*.json).
const fs = require('node:fs');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { PERICIAS, ATRIBUTOS, MAX_ATAQUES, MAX_ITENS, CAMPOS_TEXTO } = require('./ficha-pdf');
const { formatarBlocos } = require('./texto-blocos');

const ROTULO_ATRIBUTO = { for: 'For', des: 'Des', con: 'Con', int: 'Int', sab: 'Sab', car: 'Car' };
const CHAVE_ATRIBUTO = Object.fromEntries(Object.entries(ROTULO_ATRIBUTO).map(([k, v]) => [v.toLowerCase(), k]));

function treinoPorNivel(nivel) {
  if (nivel >= 15) return 6;
  if (nivel >= 7) return 4;
  return 2;
}

function valorAtributo(dados, rotulo) {
  const chave = CHAVE_ATRIBUTO[String(rotulo).toLowerCase()];
  if (!chave) throw new Error(`Atributo desconhecido: "${rotulo}"`);
  return Number(dados.atributos[chave]);
}

function penalidadeArmadura(dados) {
  return Number(dados.armadura?.penalidade || 0) + Number(dados.escudo?.penalidade || 0);
}

// Mesma conta que a ficha editavel faz nos scripts dela (e que o Roll20 faz
// na ficha Jogo do Ano): atributo + 1/2 nivel + treino + outros, menos
// penalidade de armadura nas pericias marcadas com "+".
function calcularPericia(dados, pericia) {
  const info = dados.pericias?.[pericia.chave] || {};
  const atributo = info.atributo || pericia.padrao;
  const meioNivel = Math.floor(dados.nivel / 2);
  const treino = info.treinada ? treinoPorNivel(dados.nivel) : 0;
  const outros = Number(info.outros || 0);
  const pen = pericia.penalidade ? penalidadeArmadura(dados) : 0;
  const mod = valorAtributo(dados, atributo);
  return { atributo, mod, meioNivel, treino, outros, treinada: Boolean(info.treinada), total: mod + meioNivel + treino + outros - pen, nome: info.nome };
}

function calcularDefesa(dados) {
  const d = dados.defesa || {};
  const mod = d.somaAtributo ? valorAtributo(dados, d.atributo || 'Des') : 0;
  return 10 + mod + Number(dados.armadura?.defesa || 0) + Number(dados.escudo?.defesa || 0) + Number(d.outros || 0);
}

// Confere os numeros calculados contra os da ficha original: pega erro de
// transcricao (pericia treinada esquecida, atributo trocado...).
function conferirTotais(dados) {
  const divergencias = [];
  for (const pericia of PERICIAS) {
    const esperado = dados.totaisEsperados?.[pericia.chave];
    if (esperado === undefined) continue;
    const { total } = calcularPericia(dados, pericia);
    if (total !== esperado) divergencias.push(`${pericia.chave}: calculado ${total}, ficha original ${esperado}`);
  }
  if (dados.defesa?.total !== undefined && calcularDefesa(dados) !== dados.defesa.total) {
    divergencias.push(`defesa: calculado ${calcularDefesa(dados)}, ficha original ${dados.defesa.total}`);
  }
  return divergencias;
}

function formatarMagias(magias) {
  return formatarBlocos(
    (magias || []).map((m) => {
      const detalhes = [
        m.execucao && `Execução: ${m.execucao}`,
        m.alcance && `Alcance: ${m.alcance}`,
        m.area && `Área: ${m.area}`,
        m.alvo && `Alvo: ${m.alvo}`,
        m.duracao && `Duração: ${m.duracao}`,
        m.resistencia && `Resistência: ${m.resistencia}`,
      ].filter(Boolean);
      return { nome: m.nome, partes: m.partes, descricao: [detalhes.join(' · '), m.descricao].filter(Boolean).join('\n') };
    })
  );
}

function sinal(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

// A fonte padrao dos campos (Helvetica, codificacao WinAnsi) nao tem alguns
// caracteres (setas, sobrescritos). Troca por equivalentes antes de gravar,
// senao o pdf-lib aborta ao gerar a aparencia do campo.
const TROCAS = { '→': '->', '⁺': '+', '−': '-', '≥': '>=', '≤': '<=', '✓': 'v' };
function paraWinAnsi(texto, fonte) {
  return Array.from(String(texto))
    .map((c) => {
      if (c === '\n') return c;
      try {
        fonte.encodeText(c);
        return c;
      } catch {
        return TROCAS[c] ?? '?';
      }
    })
    .join('');
}

// Quebra o texto em linhas que caibam na largura, como o leitor de PDF faz.
function contarLinhas(texto, fonte, tamanho, largura) {
  let linhas = 0;
  for (const paragrafo of texto.split('\n')) {
    let atual = '';
    linhas += 1;
    for (const palavra of paragrafo.split(' ')) {
      const tentativa = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(tentativa, tamanho) > largura && atual) {
        linhas += 1;
        atual = palavra;
      } else {
        atual = tentativa;
      }
    }
  }
  return linhas;
}

// Os campos grandes da pagina 2 tem fonte fixa (8 ou 10pt); texto que nao
// cabe some (o PDF corta). Reduz a fonte ate caber, com um minimo legivel.
function ajustarFonte(campo, texto, fonte, { maximo = 8, minimo = 5 } = {}) {
  const { width, height } = campo.acroField.getWidgets()[0].getRectangle();
  for (let tamanho = maximo; tamanho >= minimo; tamanho -= 0.25) {
    const linhas = contarLinhas(texto, fonte, tamanho, width - 4);
    if (linhas * tamanho * 1.17 <= height - 4) return { tamanho, coube: true };
  }
  return { tamanho: minimo, coube: false };
}

async function preencherFichaT20(caminhoModelo, dados) {
  const pdf = await PDFDocument.load(fs.readFileSync(caminhoModelo), { ignoreEncryption: true });
  const form = pdf.getForm();
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const avisos = [];

  // Varios campos da ficha (Magias, Habilidades, PVs Atuais...) vem marcados
  // como "rich text", que o pdf-lib nao consegue ler nem redesenhar. O
  // conteudo que gravamos e texto puro, entao a formatacao rica e desligada.
  for (const campo of form.getFields()) {
    if (campo.constructor.name === 'PDFTextField') campo.disableRichFormatting();
  }

  const texto = (nome, valor) => {
    if (valor === undefined || valor === null || valor === '') return;
    form.getTextField(nome).setText(paraWinAnsi(String(valor), fonte));
  };
  const textoLongo = (nome, valor, opcoes) => {
    if (!valor) return;
    const limpo = paraWinAnsi(valor, fonte);
    const campo = form.getTextField(nome);
    campo.enableMultiline();
    const { tamanho, coube } = ajustarFonte(campo, limpo, fonte, opcoes);
    campo.setFontSize(tamanho);
    campo.setText(limpo);
    if (!coube) avisos.push(`o texto de "${nome}" nao coube inteiro nem com fonte ${tamanho}pt`);
  };
  const marcar = (nome, valor) => (valor ? form.getCheckBox(nome).check() : form.getCheckBox(nome).uncheck());
  const escolher = (nome, valor) => form.getDropdown(nome).select(valor);

  // Cabecalho
  texto('NOME DO PERSONAGEM', dados.nome);
  texto('JOGADOR', dados.jogador);
  texto('RAÇA', dados.raca);
  texto('ORIGEM', dados.origem);
  texto('CLASSE', dados.classe);
  texto('Lv', dados.nivel);
  texto('DIVINDADE', dados.divindade);

  for (const a of ATRIBUTOS) {
    const mod = Number(dados.atributos[a.chave]);
    texto(a.campo, 10 + 2 * mod);
    texto(a.campoMod, mod);
  }

  texto('PVs Totais', dados.pv?.max);
  texto('PVs Atuais', dados.pv?.atual);
  texto('PMs Totais', dados.pm?.max);
  texto('PMs Atuais', dados.pm?.atual);

  // Pericias
  for (const pericia of PERICIAS) {
    const c = calcularPericia(dados, pericia);
    marcar(pericia.campoTreinada, c.treinada);
    escolher(pericia.campoAtributo, c.atributo);
    texto(pericia.campoModAtributo, c.mod);
    texto(pericia.campoMeioNivel, c.meioNivel);
    texto(pericia.campoTreino, c.treino);
    texto(pericia.campoOutros, c.outros);
    texto(pericia.campoTotal, c.total);
    if (pericia.campoNome) texto(pericia.campoNome, c.nome);
  }

  // Defesa, armadura e escudo
  const defesa = dados.defesa || {};
  texto('Base CA', 10);
  marcar('arm pesa', Boolean(defesa.somaAtributo));
  escolher('SeleAtribDefe', defesa.atributo || 'Des');
  texto('ModAtribDefe', valorAtributo(dados, defesa.atributo || 'Des'));
  texto('B.Arm', dados.armadura?.defesa ?? 0);
  texto('B.Esc', dados.escudo?.defesa ?? 0);
  texto('Outros B.CA', defesa.outros ?? 0);
  texto('CA', calcularDefesa(dados));
  if (dados.armadura) {
    texto('Armadura', dados.armadura.nome);
    texto('B.Arm1', dados.armadura.defesa);
    texto('Pa', dados.armadura.penalidade);
  }
  if (dados.escudo) {
    texto('Escudo', dados.escudo.nome);
    texto('B.Esc2', dados.escudo.defesa);
    texto('Pe', dados.escudo.penalidade);
  }
  texto('PArmTotal', penalidadeArmadura(dados));

  // Ataques
  const ataques = dados.ataques || [];
  if (ataques.length > MAX_ATAQUES) avisos.push(`a ficha so tem ${MAX_ATAQUES} linhas de ataque; ${ataques.length - MAX_ATAQUES} ficaram de fora`);
  ataques.slice(0, MAX_ATAQUES).forEach((at, i) => {
    const n = i + 1;
    texto(`Ataque ${n}`, at.nome);
    texto(`Bônus Atq ${n}`, at.bonus);
    texto(`Dano ${n}`, at.dano);
    texto(`Crítico ${n}`, at.critico);
    texto(`Tipo ${n}`, at.tipo);
    texto(`Alcance ${n}`, at.alcance);
  });

  // Outros dados da pagina 1
  if (dados.tamanho) escolher('SeleTamanho', dados.tamanho);
  texto('Desloc', dados.deslocamento);
  texto('Exp', dados.xp);
  texto('T', dados.ts);
  texto('TO', dados.to);
  textoLongo(CAMPOS_TEXTO.proficiencias, dados.proficiencias, { maximo: 8, minimo: 5 });

  const itens = dados.equipamento || [];
  if (itens.length > MAX_ITENS) avisos.push(`a ficha so tem ${MAX_ITENS} linhas de equipamento; ${itens.length - MAX_ITENS} ficaram de fora`);
  itens.slice(0, MAX_ITENS).forEach((item, i) => {
    const qtd = Number(item.qtd || 1);
    texto(`Item${i + 1}`, qtd > 1 ? `${qtd}× ${item.nome}` : item.nome);
    texto(`PesoItem${i + 1}`, item.espacos);
  });
  if (dados.carga) {
    texto('CargaTotal', dados.carga.total);
    texto('CargaMax', dados.carga.maxima);
  }
  texto(CAMPOS_TEXTO.observacao, dados.observacao);

  // Pagina 2
  if (dados.magia) {
    escolher('SeleAtribMagia', dados.magia.atributo);
    texto('ModAtribMagia', valorAtributo(dados, dados.magia.atributo));
    texto('TesteResist', dados.magia.cd);
  }
  textoLongo(CAMPOS_TEXTO.descricao, dados.descricao);
  textoLongo(CAMPOS_TEXTO.habilidadesRacaOrigem, formatarBlocos(dados.habilidadesRacaOrigem || []));
  textoLongo(CAMPOS_TEXTO.habilidadesClassePoderes, formatarBlocos(dados.habilidadesClassePoderes || []));
  textoLongo(CAMPOS_TEXTO.magias, formatarMagias(dados.magias));
  textoLongo(CAMPOS_TEXTO.anotacoes, dados.anotacoes, { maximo: 10, minimo: 5 });

  avisos.push(...conferirTotais(dados).map((d) => `total diferente da ficha original — ${d}`));

  const bytes = await pdf.save();
  return { bytes, avisos };
}

module.exports = { preencherFichaT20, calcularPericia, calcularDefesa, conferirTotais, formatarMagias, sinal };

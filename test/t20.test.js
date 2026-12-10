const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildMapping, parseDano, parseCritico } = require('../src/t20/mapping');
const { formatarBlocos, lerBlocos } = require('../src/t20/texto-blocos');
const { conferirTotais } = require('../src/t20/preencher-pdf');
const { detectarSistema, obterSistema } = require('../src/sistemas');

const MODELO = path.join(__dirname, '..', 'modelos', 'T20 - Ficha Editável.pdf');
const FICHAS = path.join(__dirname, '..', 'fichas', 't20');
const lerJson = (nome) => JSON.parse(fs.readFileSync(path.join(FICHAS, nome), 'utf8'));

const achar = (instrucoes, attr, chaveValor) =>
  instrucoes.find((i) => i.attr === attr && (chaveValor === undefined || i.chaveValor === chaveValor));

test('dano e critico no formato da ficha', () => {
  assert.deepEqual(parseDano('3d4+8'), { dado: '3d4', extra: 8 });
  assert.deepEqual(parseDano('1d6–1'), { dado: '1d6', extra: -1 });
  assert.deepEqual(parseDano('2d6'), { dado: '2d6', extra: 0 });
  assert.equal(parseDano('1d8 luz'), null);
  assert.deepEqual(parseCritico('x2'), { margem: 20, multiplicador: 2 });
  assert.deepEqual(parseCritico('19/x3'), { margem: 19, multiplicador: 3 });
  assert.equal(parseCritico('—'), null);
});

test('blocos de habilidade vao e voltam do texto sem perda', () => {
  const entradas = [
    { nome: 'Armadura de Allihanna', partes: ['1 PM', 'Movimento', 'Dahllan'], descricao: 'Linha 1\nLinha 2' },
    { nome: 'Sem partes', partes: [], descricao: '' },
  ];
  assert.deepEqual(lerBlocos(formatarBlocos(entradas)), entradas);
});

test('campos vazios do PDF nao viram instrucao', () => {
  const instrucoes = buildMapping({ 'NOME DO PERSONAGEM': 'X', JOGADOR: '', ORIGEM: '  ', 'PVs Totais': '' });
  assert.ok(achar(instrucoes, 'character_name'));
  assert.equal(achar(instrucoes, 'playername'), undefined);
  assert.equal(achar(instrucoes, 'torigin'), undefined);
  assert.equal(achar(instrucoes, 'vida'), undefined);
});

test('detecta o sistema pelo PDF e aceita apelidos', () => {
  assert.equal(detectarSistema({ SeleAtribAcro: 'Des' }).id, 't20');
  assert.equal(detectarSistema({ ProficienciesLang: '' }).id, 'dnd5e');
  assert.equal(detectarSistema({ qualquer: 1 }), null);
  assert.equal(obterSistema('Tormenta 20').id, 't20');
  assert.equal(obterSistema('2').id, 't20');
  assert.throws(() => obterSistema('gurps'), /desconhecido/);
});

test('dados transcritos batem com os totais das fichas originais', () => {
  for (const arquivo of ['hortencia.json', 'darin.json']) {
    assert.deepEqual(conferirTotais(lerJson(arquivo)), [], arquivo);
  }
});

test('round-trip: JSON -> ficha editavel -> instrucoes do Roll20', { skip: !fs.existsSync(MODELO) && 'modelo da ficha T20 ausente' }, async () => {
  const { preencherFichaT20 } = require('../src/t20/preencher-pdf');
  const { readPdfFields } = require('../src/pdf-fields');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 't20-'));

  const gerar = async (arquivo) => {
    const { bytes, avisos } = await preencherFichaT20(MODELO, lerJson(arquivo));
    assert.deepEqual(avisos, [], arquivo);
    const saida = path.join(pasta, arquivo.replace('.json', '.pdf'));
    fs.writeFileSync(saida, bytes);
    return buildMapping(await readPdfFields(saida));
  };

  const h = await gerar('hortencia.json');
  assert.equal(achar(h, 'character_name').valor, 'Hortência Primaveral');
  assert.equal(achar(h, 'sab').valor, '6');
  assert.equal(achar(h, 'for').valor, '-1');
  assert.equal(achar(h, 'vidatotal').valor, '30');
  assert.equal(achar(h, 'vida').valor, '30'); // PV atuais em branco -> cheio
  assert.equal(achar(h, 'cura_treinada').valor, true);
  assert.equal(achar(h, 'acrobacia_treinada').valor, false);
  assert.equal(achar(h, 'adestramentooutros').valor, '2');
  assert.equal(achar(h, 'acrobaciaoutros').valor, '0'); // penalidade de armadura NAO entra em outros
  assert.equal(achar(h, 'armadurapenalidade1').valor, '3');
  assert.equal(achar(h, 'defesaatributo').valor, '1');
  assert.equal(achar(h, 'cdoutros').valor, '1'); // 18 = 10 + 1 + 6 + 1 (Xamã Místico)
  assert.equal(achar(h, 'danoextraataque', 'Clava').valor, '-1');
  assert.equal(achar(h, 'nomeataque', 'Curar Ferimentos (truque)'), undefined); // nao e arma
  assert.equal(achar(h, 'equipquantity', 'Bálsamo restaurador (2d4+6 PV, ação completa)').valor, '2');
  assert.equal(achar(h, 'skillpm', 'Armadura de Allihanna').valor, '1 PM');
  assert.equal(achar(h, 'namepower', 'Dedo Verde').secao, 'repeating_powers');
  assert.equal(achar(h, 'spellalcance', 'Curar Ferimentos').valor, 'Toque');
  assert.equal(achar(h, 'spellalvoarea', 'Controlar Plantas').valor, 'Quadrado 9 m');

  const d = await gerar('darin.json');
  assert.equal(achar(d, 'lutaatributo2').valor, 'INT');
  assert.equal(achar(d, 'oficionome').valor, 'Engenhoqueiro');
  assert.equal(achar(d, 'oficiooutros').valor, '2');
  assert.equal(achar(d, 'defesaatributo').valor, '0');
  assert.equal(achar(d, 'defesaoutros').valor, '9');
  assert.equal(achar(d, 'bonusataque', 'Marreta').valor, '0'); // +10 = Luta 10 + 0
  assert.equal(achar(d, 'multiplicadorcriticoataque', 'Martelo leve').valor, '4');
  assert.equal(achar(d, 'armadura2'), undefined); // sem escudo
  assert.equal(achar(d, 'periciaextra', 'Ofício (artesão)').valor, 'Ofício (artesão)');
  assert.doesNotMatch(achar(d, 'charnotes').valor, /Perícia extra/);
});

test('variante classica: atributo vira valor, campos inexistentes vao para as notas', () => {
  const { buildMapping } = require('../src/t20/mapping');
  const campos = {
    'NOME DO PERSONAGEM': 'Teste', Lv: '5', For: '14', ModFor: '2', ModDes: '3', DIVINDADE: 'Khalmyr',
    Desloc: '9m', 'arm pesa': true, SeleAtribDefe: 'Car', ModCar: '4', 'Outros B.CA': '1',
  };
  const porAttr = (lista) => Object.fromEntries(lista.filter((i) => !i.secao).map((i) => [i.attr, i.valor]));
  const classica = porAttr(buildMapping(campos, { variante: 'classica' }));
  assert.equal(classica.for, '14');
  assert.equal(classica.des, '16'); // sem valor no PDF: 10 + 2*mod
  assert.equal(classica.defesadestreza, '0'); // atributo da Defesa e CAR, nao DES
  assert.equal(classica.defesaoutros, '5'); // 1 + mod de CAR
  assert.equal(classica.divindade, undefined);
  assert.match(classica.charnotes, /Divindade: Khalmyr\nDeslocamento: 9m/);
  const jda = porAttr(buildMapping(campos));
  assert.equal(jda.for, '2');
  assert.equal(jda.divindade, 'Khalmyr');
});

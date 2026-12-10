const test = require('node:test');
const assert = require('node:assert/strict');
const { planejar, conferir } = require('../src/t20/plano-atributos');

const geradorDeIds = () => {
  let n = 0;
  return () => `-Z${String(n++).padStart(18, '0')}`;
};
const L1 = '-AAAAAAAAAAAAAAAAAA1';
const L2 = '-AAAAAAAAAAAAAAAAAA2';

test('atualiza o atributo existente, apaga copias e cria o que falta', () => {
  const existentes = [
    { id: '-a1', name: 'playername', current: 'Velho' },
    { id: '-a2', name: 'playername', current: 'Copia' },
    { id: '-a3', name: 'for_mod', current: 0 },
    { id: '-a4', name: 'for_mod', current: 0 },
    { id: '-a5', name: 'trace', current: 'Kliren' },
  ];
  const instrucoes = [
    { attr: 'playername', tipo: 'text', valor: 'Felipe' },
    { attr: 'trace', tipo: 'text', valor: 'Kliren' },
    { attr: 'luta_treinada', tipo: 'checkbox', valor: true },
    { attr: 'lutaatributo2', tipo: 'select-rotulo', valor: 'INT' },
  ];
  const plano = planejar({ existentes, instrucoes, novoId: geradorDeIds() });
  assert.deepEqual(plano.apagar.sort(), ['-a2', '-a4']);
  const porNome = Object.fromEntries(plano.gravar.map((a) => [a.name, a]));
  assert.equal(porNome.playername.id, '-a1'); // reaproveita o mais antigo
  assert.equal(porNome.playername.current, 'Felipe');
  assert.equal(porNome.trace, undefined); // ja estava certo
  assert.equal(porNome.luta_treinada.current, '1');
  assert.equal(porNome.lutaatributo2.current, '@{int_mod}');
});

test('linhas repetitivas: acha pelo nome, junta repetidas, cria nova, lista sobras', () => {
  const existentes = [
    { id: '-b1', name: `repeating_attacks_${L1}_nomeataque`, current: 'Clava' },
    { id: '-b2', name: `repeating_attacks_${L1}_danoataque`, current: '1d4' },
    { id: '-b3', name: `repeating_attacks_${L2}_nomeataque`, current: 'clava' },
    { id: '-b4', name: 'repeating_powers_-CCCCCCCCCCCCCCCCCC1_namepower', current: 'Poder antigo' },
  ];
  const base = { secao: 'repeating_attacks', chaveAttr: 'nomeataque' };
  const instrucoes = [
    { ...base, chaveValor: 'Clava', attr: 'nomeataque', tipo: 'text', valor: 'Clava' },
    { ...base, chaveValor: 'Clava', attr: 'danoataque', tipo: 'text', valor: '1d6' },
    { ...base, chaveValor: 'Clava', attr: 'ataquepericia', tipo: 'select-rotulo', valor: 'LUTA' },
    { ...base, chaveValor: 'Arco', attr: 'nomeataque', tipo: 'text', valor: 'Arco' },
  ];
  const plano = planejar({ existentes, instrucoes, novoId: geradorDeIds() });
  assert.deepEqual(plano.apagar, ['-b3']); // a linha repetida "clava"
  const nomes = plano.gravar.map((a) => `${a.name}=${a.current}`);
  assert.ok(nomes.includes(`repeating_attacks_${L1}_danoataque=1d6`));
  assert.ok(nomes.includes(`repeating_attacks_${L1}_ataquepericia=@{lutatotal}`));
  assert.ok(nomes.includes(`repeating_attacks_${L1}_danocriticoataque=1d6 + 1d6`));
  assert.ok(nomes.some((n) => /^repeating_attacks_-Z0+\d_nomeataque=Arco$/.test(n)));
  assert.deepEqual(plano.linhasNaoUsadas.map((l) => l.nome), ['Poder antigo']);
});

test('conferir aponta copias e valores errados', () => {
  const desejados = [{ name: 'a', current: '1' }, { name: 'b', current: '2' }, { name: 'c', current: '3' }];
  const lidos = [{ name: 'a', current: '1' }, { name: 'b', current: '9' }, { name: 'c', current: '3' }, { name: 'C', current: '3' }];
  assert.deepEqual(conferir(lidos, desejados).map((p) => p.name), ['b', 'c']);
});

test('rotulo de opcao desconhecido falha em vez de gravar lixo', () => {
  assert.throws(() => planejar({ existentes: [], instrucoes: [{ attr: 'tamanho', tipo: 'select-rotulo', valor: 'Médio' }], novoId: geradorDeIds() }), /nao sei o valor/);
});

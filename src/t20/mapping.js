// PDF editavel de Tormenta 20 -> instrucoes para a ficha "Tormenta20 - Jogo
// do Ano" do Roll20 (atributos conferidos no HTML oficial da ficha, em
// github.com/Roll20/roll20-character-sheets/tree/master/Tormenta20 - Jogo do Ano).
//
// Tipos de instrucao:
//   text           input/textarea: escreve o valor
//   checkbox       marca/desmarca
//   select         escolhe a <option> pelo VALUE
//   select-rotulo  escolhe a <option> pelo TEXTO visivel (as opcoes de
//                  atributo das pericias tem formulas como value, ex.
//                  "@{sab_mod} + @{condicaopermental}"; o texto "SAB" e estavel)
// Instrucoes de secao repetitiva (ataques, poderes, magias...) levam
// secao/chaveAttr/chaveValor: a linha certa e achada pelo NOME (ex.
// nomeataque = "Clava") e criada se ainda nao existir.
const { PERICIAS, ATRIBUTOS, MAX_ATAQUES, MAX_ITENS, CAMPOS_TEXTO } = require('./ficha-pdf');
const { lerBlocos } = require('./texto-blocos');

const str = (v) => String(v ?? '').trim();
const num = (v) => {
  const n = Number(str(v).replace(/[–−]/g, '-').replace(/^\+/, ''));
  return str(v) === '' || Number.isNaN(n) ? null : n;
};

// "3d4+8" -> { dado: '3d4', extra: 8 }; "1d6–1" -> { dado: '1d6', extra: -1 }
function parseDano(texto) {
  const m = /^(\d+d\d+)\s*(?:([+-])\s*(\d+))?$/i.exec(str(texto).replace(/[–−]/g, '-'));
  if (!m) return null;
  return { dado: m[1].toLowerCase(), extra: m[2] ? Number(`${m[2]}${m[3]}`) : 0 };
}

// "x2" -> 20/2; "19/x3" -> 19/3; "18-20/x2" -> 18/2
function parseCritico(texto) {
  const t = str(texto).toLowerCase().replace(/\s+/g, '');
  const m = /^(?:(\d+)(?:-20)?\/)?x(\d+)$/.exec(t);
  if (!m) return null;
  return { margem: m[1] ? Number(m[1]) : 20, multiplicador: Number(m[2]) };
}

const EXECUCOES = /^(padr[aã]o|movimento|completa|livre|rea[cç][aã]o|sempre ativo|passiv[ao])$/i;

function habilidadeParaInstrucoes(entrada, classica) {
  const ehPoder = entrada.partes.some((p) => /poder/i.test(p));
  const secao = ehPoder ? 'repeating_powers' : 'repeating_abilities';
  const chaveAttr = ehPoder ? 'namepower' : 'nameability';
  const descAttr = ehPoder ? 'powerdescription' : 'abilitydescription';
  const pm = entrada.partes.find((p) => /\bPM\b/.test(p));
  const execucao = entrada.partes.find((p) => EXECUCOES.test(p));
  const fonte = entrada.partes.filter((p) => p !== pm && p !== execucao).join(' · ');
  const base = { secao, chaveAttr, chaveValor: entrada.nome };
  // A ficha classica nao tem campos de PM/execucao/fonte: vao numa primeira
  // linha da descricao, para nao perder a informacao.
  if (classica) {
    const cabecalho = [pm, execucao, fonte].filter(Boolean).join(' · ');
    const descricao = [cabecalho && `[${cabecalho}]`, entrada.descricao].filter(Boolean).join('\n');
    return [
      { ...base, attr: chaveAttr, tipo: 'text', valor: entrada.nome },
      descricao && { ...base, attr: descAttr, tipo: 'text', valor: descricao },
    ].filter(Boolean);
  }
  return [
    { ...base, attr: chaveAttr, tipo: 'text', valor: entrada.nome },
    pm && { ...base, attr: 'skillpm', tipo: 'text', valor: pm },
    execucao && { ...base, attr: 'skillexecucao', tipo: 'text', valor: execucao },
    fonte && { ...base, attr: 'skillfonte', tipo: 'text', valor: fonte },
    entrada.descricao && { ...base, attr: descAttr, tipo: 'text', valor: entrada.descricao },
  ].filter(Boolean);
}

const DETALHES_MAGIA = {
  execução: 'spellexecucao',
  alcance: 'spellalcance',
  área: 'spellalvoarea',
  alvo: 'spellalvoarea',
  duração: 'spellduracao',
  resistência: 'spellresistencia',
};

function magiaParaInstrucoes(entrada, cd) {
  const circulo = Math.min(5, Math.max(1, Number((/(\d)\s*$/.exec(entrada.partes[0] || '') || [])[1] || 1)));
  const base = { secao: `repeating_spells${circulo}`, chaveAttr: 'namespell', chaveValor: entrada.nome };
  const instrucoes = [{ ...base, attr: 'namespell', tipo: 'text', valor: entrada.nome }];
  if (entrada.partes.length) instrucoes.push({ ...base, attr: 'spelltipo', tipo: 'text', valor: entrada.partes.join(' · ') });
  if (cd !== null && cd !== undefined) instrucoes.push({ ...base, attr: 'spellcd', tipo: 'text', valor: String(cd) });

  const linhas = entrada.descricao ? entrada.descricao.split('\n') : [];
  if (linhas.length && /^execu[cç][aã]o:/i.test(linhas[0])) {
    for (const pedaco of linhas.shift().split(/\s*·\s*/)) {
      const m = /^([^:]+):\s*(.+)$/.exec(pedaco);
      const attr = m && DETALHES_MAGIA[m[1].trim().toLowerCase()];
      if (attr) instrucoes.push({ ...base, attr, tipo: 'text', valor: m[2].trim() });
    }
  }
  if (linhas.length) instrucoes.push({ ...base, attr: 'spelldescription', tipo: 'text', valor: linhas.join('\n') });
  return instrucoes;
}

// Linha opcional nas Anotacoes para pericias que nao cabem na ficha (ela so
// tem 2 Oficios): "Perícia extra: Ofício (artesão) [Int · treinada · outros 0]"
const PERICIA_EXTRA = /^per[ií]cia extra:\s*(.+?)\s*\[(.+)\]\s*$/im;

function periciasExtras(anotacoes) {
  const instrucoes = [];
  for (const linha of str(anotacoes).split('\n')) {
    const m = PERICIA_EXTRA.exec(linha);
    if (!m) continue;
    const partes = m[2].split(/\s*·\s*/);
    const atributo = partes.find((p) => /^(for|des|con|int|sab|car)$/i.test(p));
    const outros = partes.map((p) => /^outros\s*([+-]?\d+)$/i.exec(p)).find(Boolean);
    const base = { secao: 'repeating_skills', chaveAttr: 'periciaextra', chaveValor: m[1] };
    instrucoes.push({ ...base, attr: 'periciaextra', tipo: 'text', valor: m[1] });
    if (atributo) instrucoes.push({ ...base, attr: 'periciaextraatributo2', tipo: 'select-rotulo', valor: atributo.toUpperCase() });
    instrucoes.push({ ...base, attr: 'periciaextratreinada', tipo: 'checkbox', valor: partes.some((p) => /^treinad[ao]$/i.test(p)) });
    if (outros) instrucoes.push({ ...base, attr: 'periciaextraoutros', tipo: 'text', valor: String(Number(outros[1])) });
  }
  return instrucoes;
}

// Variantes da ficha "Tormenta20" no Roll20 (testado ao vivo, dez/2026):
//   'jda'      "Tormenta20 - Jogo do Ano": atributo = modificador; tem
//              divindade, tamanho, deslocamento, CD de magia, pericias extras.
//   'classica' versao antiga (ainda usada por jogos criados antes): atributo
//              = valor (10, 14...) e o modificador e calculado; nao tem esses
//              campos — o que nao cabe vai para as anotacoes (charnotes).
// O roll20-updater detecta a variante ao abrir a ficha (ver sistemas.js).
function buildMapping(c, { variante = 'jda' } = {}) {
  const classica = variante === 'classica';
  const instrucoes = [];
  const notasExtras = [];
  // Correcao 1: campo vazio no PDF nunca vira instrucao (nao apaga o que ja
  // esta na ficha do Roll20).
  const texto = (attr, valor) => {
    if (str(valor) !== '') instrucoes.push({ attr, tipo: 'text', valor: str(valor) });
  };

  const nivel = num(c.Lv);
  texto('character_name', c['NOME DO PERSONAGEM']);
  texto('playername', c.JOGADOR);
  texto('trace', c['RAÇA']);
  texto('torigin', c.ORIGEM);
  texto('tlevel', [str(c.CLASSE), str(c.Lv)].filter(Boolean).join(' '));
  texto('charnivel', c.Lv);
  if (classica) {
    if (str(c.DIVINDADE)) notasExtras.push(`Divindade: ${str(c.DIVINDADE)}`);
  } else {
    texto('divindade', c.DIVINDADE);
  }

  // No Jogo do Ano o atributo E o modificador (ver ficha-pdf.js).
  const atributos = {};
  for (const a of ATRIBUTOS) {
    const mod = num(c[a.campoMod]) ?? (num(c[a.campo]) !== null ? Math.floor((num(c[a.campo]) - 10) / 2) : null);
    if (mod !== null) {
      atributos[a.rotulo] = mod;
      texto(a.chave, classica ? num(c[a.campo]) ?? 10 + 2 * mod : mod);
    }
  }

  texto('vidatotal', c['PVs Totais']);
  texto('vida', str(c['PVs Atuais']) || c['PVs Totais']);
  texto('manatotal', c['PMs Totais']);
  texto('mana', str(c['PMs Atuais']) || c['PMs Totais']);
  if (classica) {
    if (str(c.Desloc)) notasExtras.push(`Deslocamento: ${str(c.Desloc)}`);
    if (str(c.SeleTamanho)) notasExtras.push(`Tamanho: ${str(c.SeleTamanho)}`);
    if (str(c.Exp)) notasExtras.push(`XP: ${str(c.Exp)}`);
  } else {
    texto('deslocamento', c.Desloc);
    texto('xp', c.Exp);
  }
  texto('ts', c.T);
  texto('to', c.TO);
  texto('proficiencias', c[CAMPOS_TEXTO.proficiencias]);
  if (!classica && str(c.SeleTamanho)) instrucoes.push({ attr: 'tamanho', tipo: 'select-rotulo', valor: str(c.SeleTamanho) });

  // Pericias. Total, 1/2 nivel e treino o Roll20 calcula sozinho a partir
  // do nivel, do atributo escolhido e de "treinada"; so "outros" e manual.
  // A penalidade de armadura tambem e automatica la (vem da armadura), por
  // isso "outros" NAO deve incluir penalidade de armadura.
  const totais = {};
  for (const p of PERICIAS) {
    totais[p.chave] = num(c[p.campoTotal]);
    if (p.campoTreinada in c) {
      instrucoes.push({ attr: `${p.chave}_treinada`, tipo: 'checkbox', valor: Boolean(c[p.campoTreinada]) });
    }
    if (str(c[p.campoAtributo])) {
      instrucoes.push({ attr: `${p.chave}atributo2`, tipo: 'select-rotulo', valor: str(c[p.campoAtributo]).toUpperCase() });
    }
    if (num(c[p.campoOutros]) !== null) texto(`${p.chave}outros`, num(c[p.campoOutros]));
    if (p.campoNome) texto(`${p.chave}nome`, c[p.campoNome]);
  }

  // Defesa. "arm pesa" marcado = soma o atributo na Defesa.
  if (classica) {
    // A classica so sabe somar DES ("defesadestreza" Sim/Nao). Se a ficha
    // usa outro atributo, ele entra somado em "outros".
    const somaAtributo = Boolean(c['arm pesa']);
    const rotulo = str(c.SeleAtribDefe) || 'Des';
    const ehDes = /^des/i.test(rotulo);
    const modDefesa = atributos[rotulo[0].toUpperCase() + rotulo.slice(1, 3).toLowerCase()] ?? 0;
    if ('arm pesa' in c) instrucoes.push({ attr: 'defesadestreza', tipo: 'select', valor: somaAtributo && ehDes ? '1' : '0' });
    const outros = (num(c['Outros B.CA']) ?? 0) + (somaAtributo && !ehDes ? modDefesa : 0);
    if (num(c['Outros B.CA']) !== null || outros) texto('defesaoutros', outros);
  } else {
    if ('arm pesa' in c) instrucoes.push({ attr: 'defesaatributo', tipo: 'select', valor: c['arm pesa'] ? '1' : '0' });
    if (str(c.SeleAtribDefe)) instrucoes.push({ attr: 'modatributodefesa', tipo: 'select', valor: `${str(c.SeleAtribDefe).toLowerCase()}_mod` });
    if (num(c['Outros B.CA']) !== null) texto('defesaoutros', num(c['Outros B.CA']));
  }
  if (str(c.Armadura)) {
    texto('armadura1', c.Armadura);
    texto('armaduradefesa1', num(c['B.Arm1']) ?? 0);
    texto('armadurapenalidade1', Math.abs(num(c.Pa) ?? 0));
  }
  if (str(c.Escudo)) {
    texto('armadura2', c.Escudo);
    texto('armaduradefesa2', num(c['B.Esc2']) ?? 0);
    texto('armadurapenalidade2', Math.abs(num(c.Pe) ?? 0));
  }

  // CD de magias: 10 + 1/2 nivel + atributo + outros (o Roll20 calcula o resto).
  if (!classica && str(c.SeleAtribMagia)) {
    const rotulo = str(c.SeleAtribMagia);
    instrucoes.push({ attr: 'cdatributo', tipo: 'select-rotulo', valor: rotulo.toUpperCase() });
    const cd = num(c.TesteResist);
    const mod = atributos[rotulo[0].toUpperCase() + rotulo.slice(1).toLowerCase()];
    if (cd !== null && nivel !== null && mod !== undefined) texto('cdoutros', cd - 10 - Math.floor(nivel / 2) - mod);
  }

  // Ataques. No Roll20 o ataque e "total da pericia (Luta/Pontaria) +
  // bonusataque", entao bonusataque = bonus do PDF - total da pericia.
  // Linhas sem bonus numerico (ex.: magia "Vont. 18") nao sao armas e ficam
  // de fora — ja estao no bloco de magias.
  for (let i = 1; i <= MAX_ATAQUES; i++) {
    const nome = str(c[`Ataque ${i}`]);
    const bonus = num(c[`Bônus Atq ${i}`]);
    if (!nome || bonus === null) continue;
    const alcance = str(c[`Alcance ${i}`]);
    const pericia = /dist[aâ]ncia|pontaria|disparo/i.test(alcance) ? 'pontaria' : 'luta';
    const base = { secao: 'repeating_attacks', chaveAttr: 'nomeataque', chaveValor: nome };
    instrucoes.push({ ...base, attr: 'nomeataque', tipo: 'text', valor: nome });
    instrucoes.push({ ...base, attr: 'ataquepericia', tipo: 'select-rotulo', valor: pericia === 'luta' ? 'LUTA' : 'PONTARIA' });
    if (totais[pericia] !== null) {
      instrucoes.push({ ...base, attr: 'bonusataque', tipo: 'text', valor: String(bonus - totais[pericia]) });
    }
    const dano = parseDano(c[`Dano ${i}`]);
    if (dano) {
      instrucoes.push({ ...base, attr: 'danoataque', tipo: 'text', valor: dano.dado });
      instrucoes.push({ ...base, attr: 'modatributodano', tipo: 'select-rotulo', valor: 'NENHUM' });
      instrucoes.push({ ...base, attr: 'danoextraataque', tipo: 'text', valor: String(dano.extra) });
    }
    const critico = parseCritico(c[`Crítico ${i}`]);
    if (critico) {
      instrucoes.push({ ...base, attr: 'margemcriticoataque', tipo: 'text', valor: String(critico.margem) });
      instrucoes.push({ ...base, attr: 'multiplicadorcriticoataque', tipo: 'text', valor: String(critico.multiplicador) });
    }
    if (str(c[`Tipo ${i}`])) instrucoes.push({ ...base, attr: 'ataquetipodedano', tipo: 'text', valor: str(c[`Tipo ${i}`]) });
    if (alcance) instrucoes.push({ ...base, attr: 'ataquealcance', tipo: 'text', valor: alcance });
  }

  // Equipamento: "2× Bálsamo..." -> quantidade 2.
  for (let i = 1; i <= MAX_ITENS; i++) {
    const bruto = str(c[`Item${i}`]);
    if (!bruto) continue;
    const m = /^(\d+)\s*[x×]\s+(.+)$/i.exec(bruto);
    const nome = m ? m[2].trim() : bruto;
    const base = { secao: 'repeating_equipment', chaveAttr: 'equipname', chaveValor: nome };
    instrucoes.push({ ...base, attr: 'equipname', tipo: 'text', valor: nome });
    instrucoes.push({ ...base, attr: 'equipquantity', tipo: 'text', valor: m ? m[1] : '1' });
    if (num(c[`PesoItem${i}`]) !== null) instrucoes.push({ ...base, attr: classica ? 'equipweight' : 'equipslot', tipo: 'text', valor: String(num(c[`PesoItem${i}`])) });
  }

  for (const campo of [CAMPOS_TEXTO.habilidadesRacaOrigem, CAMPOS_TEXTO.habilidadesClassePoderes]) {
    for (const entrada of lerBlocos(c[campo])) instrucoes.push(...habilidadeParaInstrucoes(entrada, classica));
  }
  // Na classica a CD fica em cada magia (spellcd); no JdA e calculada (cdoutros).
  const cdMagia = classica ? num(c.TesteResist) : null;
  for (const entrada of lerBlocos(c[CAMPOS_TEXTO.magias])) instrucoes.push(...magiaParaInstrucoes(entrada, cdMagia));
  // A classica nao tem secao de pericias extras: a linha fica nas anotacoes.
  if (!classica) instrucoes.push(...periciasExtras(c[CAMPOS_TEXTO.anotacoes]));

  const notas = [
    notasExtras.join('\n'),
    str(c[CAMPOS_TEXTO.descricao]),
    str(c[CAMPOS_TEXTO.anotacoes]).split('\n').filter((l) => classica || !PERICIA_EXTRA.test(l)).join('\n').trim(),
    str(c[CAMPOS_TEXTO.observacao]),
  ].filter(Boolean);
  texto('charnotes', notas.join('\n\n'));

  return instrucoes;
}

module.exports = { buildMapping, parseDano, parseCritico };

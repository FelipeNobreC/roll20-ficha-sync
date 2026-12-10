// Planeja a gravacao das instrucoes direto nos atributos do personagem
// (banco de dados do jogo), em vez de digitar na ficha.
//
// Por que (testado ao vivo, dez/2026): a janela do navegador automatizado
// nao consegue CARREGAR os atributos que ja existem no personagem — a ficha
// sempre abre "em branco" nela. Digitar na ficha entao cria um atributo NOVO
// a cada gravacao (o servidor aceita), e o personagem acumula copias
// repetidas do mesmo campo (ex.: 10x playername). Lendo e gravando os
// atributos direto, da para atualizar o existente, apagar as copias e
// conferir de verdade o que ficou salvo.
//
// Funcao pura: recebe a lista de atributos existentes e as instrucoes, e
// devolve o que gravar e o que apagar. Quem aplica e src/roll20-firebase.js.

const normalizar = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\*/g, '')
    .trim()
    .toUpperCase();

// Valores das <option> da ficha classica (Tormenta20 antiga), pelo rotulo.
const MOD = { FOR: '@{for_mod}', DES: '@{des_mod}', CON: '@{con_mod}', INT: '@{int_mod}', SAB: '@{sab_mod}', CAR: '@{car_mod}' };
const OPCOES_CLASSICA = {
  ataquepericia: { LUTA: '@{lutatotal}', PONTARIA: '@{pontariatotal}', ATUACAO: '@{atuacaototal}' },
  modatributodano: {
    NENHUM: '0',
    FORCA: '@{for_mod}',
    DESTREZA: '@{des_mod}',
    CONSTITUICAO: '@{con_mod}',
    INTELIGENCIA: '@{int_mod}',
    SABEDORIA: '@{sab_mod}',
    CARISMA: '@{car_mod}',
  },
};

function valorDaOpcao(attr, rotulo) {
  const r = normalizar(rotulo);
  const tabela = /atributo2$/.test(attr) ? MOD : OPCOES_CLASSICA[attr];
  if (!tabela || !(r in tabela)) throw new Error(`nao sei o valor da opcao "${rotulo}" de attr_${attr}`);
  return tabela[r];
}

function valorGravado(instrucao) {
  switch (instrucao.tipo) {
    case 'checkbox':
      return instrucao.valor ? '1' : '0';
    case 'select-rotulo':
      return valorDaOpcao(instrucao.attr, instrucao.valor);
    default:
      return String(instrucao.valor);
  }
}

// "repeating_spells1_-P8WzlhOx4beFjPD-cFm_namespell" -> partes. O id da
// linha tem 20 caracteres e comeca com "-" (pode conter "_").
const NOME_REPETITIVO = /^(repeating_[^_]+)_(-.{19})_(.+)$/i;
function partesRepetitivo(nome) {
  const m = NOME_REPETITIVO.exec(nome);
  return m ? { secao: m[1].toLowerCase(), linha: m[2], campo: m[3].toLowerCase() } : null;
}

// Id de linha no formato da Roll20 (a propria ficha troca "_" por "Z").
const idDeLinha = (novoId) => novoId().replace(/_/g, 'Z');

function planejar({ existentes, instrucoes, novoId }) {
  // Ids do Firebase sao cronologicos: ordenar = do mais antigo ao mais novo.
  const atributos = [...existentes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const apagar = new Set();

  // --- linhas das secoes repetitivas -------------------------------------
  const linhas = new Map(); // "secao|linha" -> [attrs]
  for (const a of atributos) {
    const p = partesRepetitivo(a.name);
    if (!p) continue;
    const chave = `${p.secao}|${p.linha}`;
    if (!linhas.has(chave)) linhas.set(chave, []);
    linhas.get(chave).push(a);
  }
  const linhaEscolhida = new Map(); // "secao|chaveAttr|chaveValor" -> id da linha
  const linhasUsadas = new Set();
  for (const ins of instrucoes) {
    if (!ins.secao) continue;
    const grupo = `${ins.secao}|${ins.chaveAttr}|${normalizar(ins.chaveValor)}`;
    if (linhaEscolhida.has(grupo)) continue;
    const candidatas = [...linhas.entries()]
      .filter(([chave, attrs]) => chave.startsWith(`${ins.secao.toLowerCase()}|`) && !linhasUsadas.has(chave) &&
        attrs.some((a) => partesRepetitivo(a.name).campo === ins.chaveAttr.toLowerCase() && normalizar(a.current) === normalizar(ins.chaveValor)))
      .map(([chave]) => chave);
    let linha;
    if (candidatas.length) {
      linha = candidatas[0].split('|')[1];
      linhasUsadas.add(candidatas[0]);
      // Linhas repetidas (mesmo nome) criadas por execucoes anteriores: some.
      for (const extra of candidatas.slice(1)) {
        linhasUsadas.add(extra);
        for (const a of linhas.get(extra)) apagar.add(a.id);
      }
    } else {
      linha = idDeLinha(novoId);
    }
    linhaEscolhida.set(grupo, linha);
  }

  // --- valores desejados ----------------------------------------------------
  const desejados = new Map(); // nome em minusculas -> { name, current }
  const definir = (name, current) => desejados.set(name.toLowerCase(), { name, current });
  const porLinha = new Map();
  for (const ins of instrucoes) {
    if (!ins.secao) {
      definir(ins.attr, valorGravado(ins));
      continue;
    }
    const linha = linhaEscolhida.get(`${ins.secao}|${ins.chaveAttr}|${normalizar(ins.chaveValor)}`);
    const nome = `${ins.secao}_${linha}_${ins.attr}`;
    definir(nome, valorGravado(ins));
    if (!porLinha.has(`${ins.secao}_${linha}`)) porLinha.set(`${ins.secao}_${linha}`, {});
    porLinha.get(`${ins.secao}_${linha}`)[ins.attr] = valorGravado(ins);
  }
  // Dano critico do ataque: na ficha e calculado por um sheet worker que so
  // roda quando o dano muda NA FICHA — aqui ele e gravado junto.
  for (const [prefixo, v] of porLinha) {
    if (!prefixo.startsWith('repeating_attacks_') || v.danoataque === undefined) continue;
    const vezes = Number(v.multiplicadorcriticoataque) || 2;
    definir(`${prefixo}_danocriticoataque`, Array(vezes).fill(v.danoataque).join(' + '));
  }

  // --- o que gravar / apagar ------------------------------------------------
  const gravar = [];
  const porNome = new Map();
  for (const a of atributos) {
    if (apagar.has(a.id)) continue;
    const k = a.name.toLowerCase();
    if (!porNome.has(k)) porNome.set(k, []);
    porNome.get(k).push(a);
  }
  for (const [k, { name, current }] of desejados) {
    const mesmos = porNome.get(k) || [];
    if (mesmos.length) {
      const [manter, ...copias] = mesmos;
      if (String(manter.current ?? '') !== current) gravar.push({ ...manter, current });
      for (const c of copias) apagar.add(c.id);
    } else {
      gravar.push({ id: novoId(), name, current, max: '' });
    }
  }
  // Copias repetidas de campos que nao estao nas instrucoes (ex.: os
  // calculados pela ficha, recriados a cada abertura): fica a mais antiga.
  for (const [k, mesmos] of porNome) {
    if (desejados.has(k)) continue;
    for (const c of mesmos.slice(1)) apagar.add(c.id);
  }

  // Linhas repetitivas que ja existiam e nao vieram do PDF (ex.: poderes de
  // outro personagem): NAO sao apagadas, so listadas para o relatorio.
  const linhasNaoUsadas = [...linhas.entries()]
    .filter(([chave, attrs]) => !linhasUsadas.has(chave) && attrs.some((a) => !apagar.has(a.id)))
    .map(([chave, attrs]) => {
      const [secao] = chave.split('|');
      const nome = attrs.find((a) => /^(nomeataque|nameability|namepower|namespell|equipname|periciaextra)$/.test(partesRepetitivo(a.name).campo));
      return { secao, linha: chave.split('|')[1], nome: nome ? String(nome.current) : '(sem nome)', ids: attrs.map((a) => a.id) };
    });

  return { gravar, apagar: [...apagar], desejados: [...desejados.values()], linhasNaoUsadas };
}

// Confere, depois de gravar, que cada valor desejado existe UMA vez com o
// valor certo.
function conferir(existentes, desejados) {
  const problemas = [];
  for (const { name, current } of desejados) {
    const mesmos = existentes.filter((a) => a.name.toLowerCase() === name.toLowerCase());
    if (mesmos.length !== 1) problemas.push({ name, esperado: current, motivo: `${mesmos.length} copias` });
    else if (String(mesmos[0].current ?? '') !== current) problemas.push({ name, esperado: current, lido: mesmos[0].current });
  }
  return problemas;
}

module.exports = { planejar, conferir, valorDaOpcao, partesRepetitivo };

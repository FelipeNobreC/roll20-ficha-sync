// Nomes dos campos da "T20 - Ficha Editável.pdf" (ficha oficial da Jambô,
// 2 paginas) e a chave da pericia correspondente na ficha "Tormenta20 -
// Jogo do Ano" do Roll20.
//
// Cada linha de pericia no PDF tem 6 campos: total, metade do nivel,
// atributo (lista suspensa), treino, outros e o valor do atributo. Os
// numericos usam um codigo de 2 digitos + coluna ("010" = total de
// Acrobacia, "011" = 1/2 nivel, "013" = treino, "014" = outros). ATENCAO:
// os codigos NAO seguem a ordem das linhas (Pilotagem e "21x", Nobreza
// "22x"...) — conferido pela posicao (coordenada Y) de cada campo na pagina.
const PERICIAS = [
  { chave: 'acrobacia', cod: '01', marca: 'acro', sele: 'Acro', padrao: 'Des', penalidade: true },
  { chave: 'adestramento', cod: '02', marca: 'ades', sele: 'Ades', padrao: 'Car' },
  { chave: 'atletismo', cod: '03', marca: 'atle', sele: 'Atle', padrao: 'For' },
  { chave: 'atuacao', cod: '04', marca: 'atua', sele: 'Atua', padrao: 'Car' },
  { chave: 'cavalgar', cod: '05', marca: 'caval', sele: 'Cava', padrao: 'Des' },
  { chave: 'conhecimento', cod: '06', marca: 'conhe', sele: 'Conh', padrao: 'Int' },
  { chave: 'cura', cod: '07', marca: 'cura', sele: 'Cura', padrao: 'Sab' },
  { chave: 'diplomacia', cod: '08', marca: 'dipl', sele: 'Dipl', padrao: 'Car' },
  { chave: 'enganacao', cod: '09', marca: 'enga', sele: 'Enga', padrao: 'Car' },
  { chave: 'fortitude', cod: '10', marca: 'forti', sele: 'Fort', padrao: 'Con' },
  { chave: 'furtividade', cod: '11', marca: 'furti', sele: 'Furt', padrao: 'Des', penalidade: true },
  { chave: 'guerra', cod: '12', marca: 'guerra', sele: 'Guer', padrao: 'Int' },
  { chave: 'iniciativa', cod: '13', marca: 'ini', sele: 'Inic', padrao: 'Des' },
  { chave: 'intimidacao', cod: '14', marca: 'inti', sele: 'Inti', padrao: 'Car' },
  { chave: 'intuicao', cod: '15', marca: 'intu', sele: 'Intu', padrao: 'Sab' },
  { chave: 'investigacao', cod: '16', marca: 'inve', sele: 'Inve', padrao: 'Int' },
  { chave: 'jogatina', cod: '17', marca: 'joga', sele: 'Joga', padrao: 'Car' },
  { chave: 'ladinagem', cod: '18', marca: 'ladi', sele: 'Ladi', padrao: 'Des', penalidade: true },
  { chave: 'luta', cod: '19', marca: 'luta', sele: 'Luta', padrao: 'For' },
  { chave: 'misticismo', cod: '20', marca: 'misti', sele: 'Mist', padrao: 'Int' },
  { chave: 'nobreza', cod: '22', marca: 'nobre', sele: 'Nobr', padrao: 'Int' },
  { chave: 'oficio', cod: '23', marca: 'ofi1', sele: 'Ofi1', padrao: 'Int', campoNome: 'Ofício 1' },
  { chave: 'oficio2', cod: '24', marca: 'ofi2', sele: 'Ofi2', padrao: 'Int', campoNome: 'Ofício_2' },
  { chave: 'percepcao', cod: '25', marca: 'perce', sele: 'Perc', padrao: 'Sab' },
  { chave: 'pilotagem', cod: '21', marca: 'pilo', sele: 'Pilo', padrao: 'Des' },
  { chave: 'pontaria', cod: '26', marca: 'ponta', sele: 'Pont', padrao: 'Des' },
  { chave: 'reflexos', cod: '27', marca: 'refle', sele: 'Refl', padrao: 'Des' },
  { chave: 'religiao', cod: '28', marca: 'reli', sele: 'Reli', padrao: 'Sab' },
  { chave: 'sobrevivencia', cod: '29', marca: 'sobre', sele: 'Sobr', padrao: 'Sab' },
  { chave: 'vontade', cod: '30', marca: 'vonta', sele: 'Vont', padrao: 'Sab' },
].map((p) => ({
  ...p,
  campoTotal: `${p.cod}0`,
  campoMeioNivel: `${p.cod}1`,
  campoTreino: `${p.cod}3`,
  campoOutros: `${p.cod}4`,
  campoTreinada: `Mar Trei ${p.marca}`,
  campoAtributo: `SeleAtrib${p.sele}`,
  campoModAtributo: `ModAtrib${p.sele}`,
}));

// Atributos: a ficha editavel e da 1a edicao (valor 3-18 + modificador
// calculado). No Jogo do Ano o "atributo" E o modificador. A ficha
// calcula ModX = floor((X - 10) / 2) sozinha, entao o valor gravado em X e
// 10 + 2*mod — assim qualquer recalculo do leitor de PDF chega no mesmo
// modificador. O que vai pro Roll20 e o ModX.
const ATRIBUTOS = [
  { chave: 'for', campo: 'For', campoMod: 'ModFor', rotulo: 'For' },
  { chave: 'des', campo: 'Des', campoMod: 'ModDes', rotulo: 'Des' },
  { chave: 'con', campo: 'Con', campoMod: 'ModCon', rotulo: 'Con' },
  { chave: 'int', campo: 'Int', campoMod: 'ModInt', rotulo: 'Int' },
  { chave: 'sab', campo: 'Sab', campoMod: 'ModSab', rotulo: 'Sab' },
  { chave: 'car', campo: 'Car', campoMod: 'ModCar', rotulo: 'Car' },
];

const MAX_ATAQUES = 5;
const MAX_ITENS = 15;

// Blocos de texto livre da pagina 2. Cada entrada e escrita como
//   • Nome [parte · parte · parte]
//   descricao (uma ou mais linhas)
// e lida de volta do mesmo jeito (ver texto-blocos.js).
const CAMPOS_TEXTO = {
  descricao: 'Descrição',
  habilidadesRacaOrigem: 'HabRaçasOrigem',
  habilidadesClassePoderes: 'HabClassePoderes',
  magias: 'Magias',
  anotacoes: 'Anotações',
  proficiencias: 'Proficiências',
  observacao: 'Observação',
};

module.exports = { PERICIAS, ATRIBUTOS, MAX_ATAQUES, MAX_ITENS, CAMPOS_TEXTO };

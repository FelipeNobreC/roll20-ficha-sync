// Formato dos campos de texto livre da ficha T20 (habilidades, poderes,
// magias). Cada entrada:
//
//   • Nome da habilidade [1 PM · movimento · Dahllan]
//   Descricao, em uma ou mais linhas.
//
// O mesmo formato e usado para ESCREVER o PDF (preencher-ficha-t20.js) e
// para LER de volta (mapping.js), entao o que esta no PDF e exatamente o
// que vai pro Roll20 — e uma pessoa editando o PDF a mao so precisa manter
// o "• " no comeco do nome.
const MARCADOR = '•';
const SEPARADOR = ' · ';

function formatarBlocos(entradas) {
  return entradas
    .map((e) => {
      const partes = (e.partes || []).filter(Boolean);
      const cabecalho = `${MARCADOR} ${e.nome}${partes.length ? ` [${partes.join(SEPARADOR)}]` : ''}`;
      return e.descricao ? `${cabecalho}\n${e.descricao}` : cabecalho;
    })
    .join('\n');
}

const CABECALHO = new RegExp(`^\\s*${MARCADOR}\\s*(.+?)(?:\\s*\\[(.*)\\])?\\s*$`);

function lerBlocos(texto) {
  const entradas = [];
  for (const linha of String(texto || '').replace(/\r\n?/g, '\n').split('\n')) {
    const cabecalho = CABECALHO.exec(linha);
    if (cabecalho) {
      entradas.push({
        nome: cabecalho[1].trim(),
        partes: cabecalho[2] ? cabecalho[2].split(/\s*·\s*/).map((p) => p.trim()).filter(Boolean) : [],
        descricao: '',
      });
    } else if (entradas.length && linha.trim()) {
      const atual = entradas[entradas.length - 1];
      atual.descricao = atual.descricao ? `${atual.descricao}\n${linha.trim()}` : linha.trim();
    }
    // Texto antes do primeiro "•" (ou linhas em branco) e ignorado.
  }
  return entradas;
}

module.exports = { formatarBlocos, lerBlocos };

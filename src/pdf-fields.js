const fs = require('node:fs');
const { PDFDocument } = require('pdf-lib');

// getText() recusa campos marcados como "rich text" (a ficha de Tormenta 20
// tem varios); nesse caso le o valor bruto (/V) do campo, que e o texto puro.
function lerTexto(campo) {
  try {
    return campo.getText() || '';
  } catch {
    const valor = campo.acroField.getValue();
    return valor && typeof valor.decodeText === 'function' ? valor.decodeText() : '';
  }
}

async function readPdfFields(caminhoPdf) {
  const bytes = fs.readFileSync(caminhoPdf);
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const form = pdf.getForm();
  const campos = {};

  for (const campo of form.getFields()) {
    const nome = campo.getName();
    const tipo = campo.constructor.name;

    if (tipo === 'PDFTextField') {
      campos[nome] = lerTexto(campo);
    } else if (tipo === 'PDFCheckBox') {
      campos[nome] = campo.isChecked();
    } else if (tipo === 'PDFDropdown' || tipo === 'PDFOptionList') {
      // Ficha de Tormenta 20 usa listas suspensas (atributo de cada pericia,
      // tamanho, atributo da magia): o valor util e a opcao escolhida.
      campos[nome] = campo.getSelected()[0] || '';
    }
    // PDFButton (campos de imagem, ex. foto do personagem) e outros tipos
    // nao tem valor de texto/checkbox util e sao ignorados.
  }

  return campos;
}

module.exports = { readPdfFields };

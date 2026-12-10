const fs = require('node:fs');

function loadConfig(caminho) {
  if (!fs.existsSync(caminho)) {
    throw new Error(
      `Arquivo de config não encontrado: ${caminho}. Copie config.example.json para config.json e preencha, ou passe --url.`
    );
  }
  const config = JSON.parse(fs.readFileSync(caminho, 'utf8'));
  // email/password nao sao mais exigidos: o login na Roll20 e sempre
  // manual (a Cloudflare bloqueia login automatizado), entao o script
  // nunca le essas credenciais.
  if (!config.characterUrl) {
    throw new Error(`Config inválida: campo "characterUrl" ausente em ${caminho}`);
  }
  return config;
}

function validarUrlPersonagem(url) {
  let parsed;
  try {
    parsed = new URL(String(url).trim());
  } catch {
    throw new Error(`URL do personagem inválida: "${url}"`);
  }
  if (!/(^|\.)roll20\.net$/.test(parsed.hostname)) {
    throw new Error(`A URL do personagem precisa ser do Roll20 (app.roll20.net), recebi: ${parsed.hostname}`);
  }
  if (/SEU_ID_AQUI/i.test(parsed.pathname)) {
    throw new Error('A URL do personagem ainda é a de exemplo (SEU_ID_AQUI): troque pela URL do seu personagem.');
  }
  return parsed.toString();
}

// --url na linha de comando tem prioridade; sem ela, usa o characterUrl do
// config.json. Assim da pra sincronizar varios personagens sem editar
// (nem ter) um config.json por personagem.
function resolverUrlPersonagem({ url, caminhoConfig }) {
  if (url) return validarUrlPersonagem(url);
  return validarUrlPersonagem(loadConfig(caminhoConfig).characterUrl);
}

module.exports = { loadConfig, validarUrlPersonagem, resolverUrlPersonagem };

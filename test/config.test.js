// test/config.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/config');

function escreverConfigTemp(conteudo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roll20-config-'));
  const caminho = path.join(dir, 'config.json');
  fs.writeFileSync(caminho, JSON.stringify(conteudo));
  return caminho;
}

test('carrega um config.json valido', () => {
  const caminho = escreverConfigTemp({
    characterUrl: 'https://app.roll20.net/campaigns/characters/123',
  });
  const config = loadConfig(caminho);
  assert.equal(config.characterUrl, 'https://app.roll20.net/campaigns/characters/123');
});

test('rejeita arquivo inexistente', () => {
  assert.throws(() => loadConfig('/caminho/que/nao/existe.json'), /não encontrado/);
});

test('rejeita config sem characterUrl', () => {
  const caminho = escreverConfigTemp({});
  assert.throws(() => loadConfig(caminho), /characterUrl/);
});

const { validarUrlPersonagem, resolverUrlPersonagem } = require('../src/config');

test('--url tem prioridade sobre o config.json (que nem precisa existir)', () => {
  const url = 'https://app.roll20.net/campaigns/characters/abc123';
  assert.equal(resolverUrlPersonagem({ url, caminhoConfig: '/nao/existe.json' }), url);
});

test('recusa URL que nao e do Roll20 ou ainda e a de exemplo', () => {
  assert.throws(() => validarUrlPersonagem('https://exemplo.com/x'), /Roll20/);
  assert.throws(() => validarUrlPersonagem('https://app.roll20.net/campaigns/characters/SEU_ID_AQUI'), /exemplo/);
  assert.throws(() => validarUrlPersonagem('nao e url'), /inválida/);
});

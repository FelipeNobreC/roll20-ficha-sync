# roll20-ficha-sync

Atualiza uma ficha de personagem existente no Roll20 a partir de uma
ficha em PDF preenchível. Dois sistemas:

| Sistema | PDF de origem | Ficha no Roll20 |
|---|---|---|
| D&D 5e | PDF oficial preenchível da WotC (PT-BR) | "D&D 5E by Roll20" (OGL) |
| Tormenta 20 | "T20 - Ficha Editável.pdf" (Jambô) | "Tormenta20" (Jogo do Ano ou clássica) |

## Uso rápido (Windows, sem digitar comando nenhum)

1. Baixe este projeto inteiro (botão verde **Code → Download ZIP** no
   GitHub, ou `git clone`) e descompacte numa pasta.
2. Dê dois cliques em **`sincronizar.bat`** (ou arraste o PDF em cima dele).
   Ele pergunta, nessa ordem:
   1. o **sistema** (1 = D&D 5e, 2 = Tormenta 20);
   2. o PDF da ficha — e mostra um preview do que vai ser escrito;
   3. a **URL do personagem** no Roll20 (Enter usa a do `config.json`);
   4. se pode aplicar de verdade.
3. No fim ele recarrega a ficha e **confere campo a campo** o que ficou
   salvo, e avisa com um som e uma janela.

Precisa ter o [Node.js](https://nodejs.org/) instalado (versão LTS) e o
Google Chrome ou Microsoft Edge (o Edge já vem no Windows).

## Tormenta 20: da ficha de papel ao Roll20

1. Coloque a ficha editável oficial em `modelos/T20 - Ficha Editável.pdf`
   (ela não vai no repositório).
2. Escreva os dados do personagem num JSON (modelos em `fichas/t20/`) e gere
   a ficha editável preenchida:

   ```bash
   node preencher-ficha-t20.js fichas/t20/darin.json
   ```

   Se `totaisEsperados` estiver no JSON, o script confere cada perícia e a
   Defesa contra a ficha original e avisa se algo não bate.
3. Sincronize o PDF gerado:

   ```bash
   node atualizar-ficha.js fichas/t20/darin.pdf --sistema t20 --url https://app.roll20.net/...
   ```

Como os dados de T20 viram campos do Roll20:

- **Atributos**: a ficha editável é da 1ª edição (valor + modificador); no
  Jogo do Ano o atributo é o próprio modificador. O PDF guarda
  `10 + 2×mod` no valor para os cálculos dele baterem; no Roll20 vai o modificador.
- **Perícias**: vão "treinada", atributo e "outros". Total, ½ nível, treino
  e penalidade de armadura o Roll20 calcula sozinho.
- **Ataques**: só linhas com bônus numérico (armas). O bônus vira
  `bônus - total de Luta/Pontaria`, porque o Roll20 soma a perícia.
- **Habilidades, poderes e magias**: nos campos de texto da página 2, uma
  entrada por `• Nome [partes · separadas · por ponto]` + descrição.
  Entradas com "Poder" nas partes vão para Poderes; o resto, Habilidades.
  O círculo da magia sai da primeira parte (`Divina 1` → 1º círculo).
- **Perícia extra** (ex.: 3º Ofício): linha nas Anotações
  `Perícia extra: Ofício (artesão) [Int · treinada · outros 0]`.
- Linhas de ataques, equipamento, poderes etc. são achadas **pelo nome**:
  rodar de novo atualiza a linha, não duplica.

### Duas versões da ficha Tormenta20 no Roll20

O programa descobre sozinho qual versão o jogo usa:

- **Jogo do Ano**: atributo = modificador; tem divindade, tamanho,
  deslocamento, CD de magia e perícias extras.
- **Clássica** (jogos mais antigos): atributo = valor (14, 22…). Divindade,
  deslocamento, tamanho, XP e a linha de perícia extra vão para as
  anotações; a CD vai em cada magia; PM/execução das habilidades vão na
  primeira linha da descrição.

### Link do personagem e como a gravação funciona

Use o link que aparece ao abrir a ficha dentro do jogo e clicar em "abrir em
janela separada": `https://app.roll20.net/editor/character/<jogo>/<personagem>/...`.

Com esse link, o programa **não digita na ficha**: ele grava direto nos
atributos do personagem, pelo mesmo canal que a ficha usa (a sessão do
editor do jogo). Motivo, visto ao vivo: na janela automatizada a ficha
sempre abre "em branco" (não carrega o que já está salvo), então digitar
nela criava um campo **novo** a cada gravação e o personagem acumulava
cópias repetidas. Gravando direto, o programa atualiza o campo que existe,
apaga cópias repetidas e confere lendo de volta do servidor.

- `--simular`: lê o personagem e mostra quantos campos seriam gravados e
  apagados, sem mudar nada.
- Linhas que já existiam no personagem e não estão no PDF (ex.: uma
  habilidade antiga) são **mantidas** e listadas no relatório;
  `--apagar-sobras` apaga essas linhas.
- Modificadores, Defesa total, carga etc. a própria ficha recalcula quando
  é aberta.
- Mantenha o jogo fechado em outras abas da mesma conta enquanto sincroniza.

## Uso via terminal

```bash
npm install
cp config.example.json config.json
# edite config.json com a URL do personagem
# (o comando "cp" acima e Unix/Git Bash; no cmd.exe do Windows, que nao e o
# PowerShell, use "copy config.example.json config.json" no lugar)

# revise o mapeamento antes de tocar na ficha de verdade:
node atualizar-ficha.js caminho/ficha.pdf --dry-run

# depois de revisar, aplique de verdade:
node atualizar-ficha.js caminho/ficha.pdf --config config.json

# ou sem config.json, escolhendo sistema e personagem na hora:
node atualizar-ficha.js caminho/ficha.pdf --sistema dnd5e --url https://app.roll20.net/...
```

O modo "Simple" (Inventory/FEATURES & TRAITS/Proficiencies) é ativado
automaticamente pelo próprio script a cada execução — não precisa mexer
nas configurações da ficha manualmente.

## Login

A Roll20 bloqueia login automatizado (Cloudflare). Por isso, ao rodar
sem `--dry-run`:

1. Uma janela do navegador abre sozinha — o script procura o **Google
   Chrome** e, se não achar, o **Microsoft Edge** (que já vem instalado
   no Windows) nos locais mais comuns de cada sistema operacional. Se
   nenhum dos dois for encontrado (instalação em local não padrão), edite
   a lista de caminhos em `localizarNavegador()` no
   `src/roll20-updater.js`.
2. Na primeira vez, a janela abre na página de login da Roll20 e o
   terminal fica esperando — **faça login manualmente** (até 5 minutos
   de prazo). Da segunda execução em diante, a sessão fica salva num
   perfil próprio (`~/.roll20-ficha-sync/chrome-profile`, fora do
   projeto) e você não precisa logar de novo, a menos que a sessão
   expire.
3. O script então navega até o personagem e preenche os campos sozinho,
   na mesma janela.

## Segurança dos dados

- Campo **vazio** no PDF nunca apaga o que já está no Roll20.
- O sistema escolhido precisa bater com o PDF e com a ficha aberta no
  Roll20; se não bater, nada é escrito.
- Depois de escrever, a ficha é recarregada e cada campo é relido. O que não
  ficou salvo aparece no relatório (use `--sem-verificar` para pular).

## Limitações conhecidas

### D&D 5e

- **Atributos de habilidade (Força, Destreza, etc.) não são
  preenchidos.** Nessa versão da ficha, o campo editável é o valor
  *antes* do bônus racial, e o PDF só traz o valor final (já somado) —
  escrever direto causaria bônus racial em dobro. Precisa ser ajustado
  manualmente na ficha.
- Não sincroniza magias/conjuração.
- Não cria personagem novo — só edita um que já existe.
- Suporta só a ficha "5th Edition OGL by Roll20" e o PDF oficial
  preenchível da WotC.
- Um `config.json` por jogador/personagem.
- Perícias/proficiências "personalizadas" com ferramentas específicas
  (tabela separada da ficha) não são preenchidas automaticamente — o
  texto já preenchido em "Outras Proficiências e Idiomas" cobre a
  mesma informação em formato livre.

Detalhes técnicos completos de cada descoberta (seletores, bugs de
timing, etc.) estão em `docs/roll20-5e-ogl-sheet-attrs.md`.

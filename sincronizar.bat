@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado nesta maquina.
  echo Baixe e instale em https://nodejs.org/ ^(versao LTS^) e rode este arquivo de novo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Primeira vez rodando aqui - instalando dependencias, isso demora um pouco...
  call npm install
  if errorlevel 1 (
    echo Falha ao instalar as dependencias. Confira sua conexao com a internet e tente de novo.
    pause
    exit /b 1
  )
  echo.
)

echo.
echo Qual o sistema da ficha?
echo   1 - D^&D 5e
echo   2 - Tormenta 20
set "SISTEMA="
set "SISTEMA_OPCAO="
set /p SISTEMA_OPCAO="Digite 1 ou 2 e aperte Enter: "
if "%SISTEMA_OPCAO%"=="1" set "SISTEMA=dnd5e"
if "%SISTEMA_OPCAO%"=="2" set "SISTEMA=t20"
if "%SISTEMA%"=="" (
  echo Opcao invalida. Rode de novo e escolha 1 ou 2.
  pause
  exit /b 1
)

set "PDF=%~1"
if "%PDF%"=="" (
  set /p PDF="Arraste o PDF da ficha preenchida para esta janela e aperte Enter (ou digite o caminho): "
)
rem Tira aspas que a pessoa possa ter digitado/colado junto do caminho
rem (ex.: "Copiar como caminho" do Explorer) - sempre re-adicionamos as
rem aspas abaixo na hora de chamar o node, entao o caminho funciona
rem mesmo com espaco (comum em nomes vindos da pasta Downloads). So
rem faz a troca se PDF nao estiver vazio, senao a sintaxe do "set" da erro.
if not "%PDF%"=="" set "PDF=%PDF:"=%"

if "%PDF%"=="" (
  echo Nenhum PDF informado.
  pause
  exit /b 1
)

echo.
echo === Revisando o que vai ser escrito (nenhuma mudanca feita ainda) ===
node atualizar-ficha.js "%PDF%" --sistema %SISTEMA% --dry-run
if errorlevel 1 (
  pause
  exit /b 1
)

echo.
echo Cole a URL do personagem no Roll20 (copie da barra de enderecos com a
echo ficha aberta). Aperte Enter sem digitar nada para usar a do config.json.
set "URL="
set /p URL="URL: "
if not "%URL%"=="" set "URL=%URL:"=%"
if "%URL%"=="" if not exist config.json (
  copy config.example.json config.json >nul
  echo.
  echo Nenhuma URL informada e nao havia config.json: criei um nesta pasta.
  echo Abra ele no Bloco de Notas, troque a URL de exemplo pela do SEU
  echo personagem e rode de novo ^(ou cole a URL aqui na proxima vez^).
  pause
  exit /b 0
)

echo.
set /p CONFIRMA="Aplicar isso de verdade na ficha do Roll20 agora? (s/n): "
if /i not "%CONFIRMA%"=="s" (
  echo Cancelado - nada foi alterado na ficha.
  pause
  exit /b 0
)

echo.
if "%URL%"=="" (
  node atualizar-ficha.js "%PDF%" --sistema %SISTEMA% --config config.json
) else (
  node atualizar-ficha.js "%PDF%" --sistema %SISTEMA% --url "%URL%"
)

echo.
pause

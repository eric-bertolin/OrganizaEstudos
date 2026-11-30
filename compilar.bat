@echo off
rem Gera o OrganizaEstudos.exe com o compilador C# que ja vem no Windows.
rem Basta dar dois cliques: nao precisa instalar nada nem ter internet.
setlocal
cd /d "%~dp0"
title Compilando o Organiza Estudos

set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
    echo ERRO: o .NET Framework 4 nao foi encontrado neste computador.
    goto falhou
)

rem Ao criar um arquivo novo em src\interface, inclua uma linha /resource abaixo.
"%CSC%" /nologo /target:winexe /optimize+ /codepage:65001 ^
    /out:OrganizaEstudos.exe ^
    /win32icon:src\icone.ico ^
    /reference:System.Web.Extensions.dll ^
    /reference:System.Windows.Forms.dll ^
    /resource:src\interface\index.html,interface/index.html ^
    /resource:src\interface\estilos.css,interface/estilos.css ^
    /resource:src\interface\icone.svg,interface/icone.svg ^
    /resource:src\interface\js\api.js,interface/js/api.js ^
    /resource:src\interface\js\arvore.js,interface/js/arvore.js ^
    /resource:src\interface\js\dialogos.js,interface/js/dialogos.js ^
    /resource:src\interface\js\estado.js,interface/js/estado.js ^
    /resource:src\interface\js\menu.js,interface/js/menu.js ^
    /resource:src\interface\js\principal.js,interface/js/principal.js ^
    /resource:src\interface\js\tabela.js,interface/js/tabela.js ^
    /resource:src\interface\js\util.js,interface/js/util.js ^
    src\servidor\*.cs
if errorlevel 1 (
    echo.
    echo ERRO: nao foi possivel gerar o executavel.
    echo Se o Organiza Estudos estiver aberto, feche-o, espere 10 segundos e tente de novo.
    goto falhou
)

echo.
echo Pronto! Agora abra o OrganizaEstudos.exe com dois cliques.
if not "%~1"=="/silencioso" pause
exit /b 0

:falhou
if not "%~1"=="/silencioso" pause
exit /b 1

@echo off
rem Testa o projeto e gera o aplicativo para Windows. Exige o Node.js 22.12 ou mais novo.
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (
    echo Instale o Node.js em https://nodejs.org e tente de novo.
    goto falhou
)
call npm ci || goto falhou
call npm test || goto falhou
call npm run windows || goto falhou
echo.
echo Pronto! O aplicativo esta na pasta distribuicao.
pause
exit /b 0

:falhou
echo.
echo ERRO: o aplicativo nao foi gerado. Veja a mensagem acima.
pause
exit /b 1

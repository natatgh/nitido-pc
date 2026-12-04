@echo off
title Desinstalar Nitido PC
rem Resolved once, before any change of folder: %~dp0 can otherwise be evaluated again.
set "PASTA=%~dp0"
set "ESTE=%~f0"
if not exist "%PASTA%.nitido-instalado" goto :foreign
cd /d "%TEMP%"
rem Asks the copy running from this folder to close.
if exist "%PASTA%NitidoPC.exe" start "" /wait "%PASTA%NitidoPC.exe" /encerrar
rem A running program cannot be opened for writing. Nothing is written.
set TENTATIVAS=0
:wait
if exist "%PASTA%NitidoPC.exe" (2>nul (>>"%PASTA%NitidoPC.exe" (call )) || goto :busy)
if exist "%PASTA%runtime\node.exe" (2>nul (>>"%PASTA%runtime\node.exe" (call )) || goto :busy)
if exist "%PASTA%runtime\node.exe" "%PASTA%runtime\node.exe" "%PASTA%app\src\setup.js" --desinstalar

echo Nitido PC removido. O historico da Lixeira continua em %%LOCALAPPDATA%%\NitidoPC.
if not defined NITIDO_SEM_PAUSA pause
rem Only the files this program installed are removed. The folder goes only if empty.
(goto) 2>nul & rmdir /s /q "%PASTA%app" & rmdir /s /q "%PASTA%runtime" & del /q "%PASTA%NitidoPC.exe" "%PASTA%Microsoft.Web.WebView2.Core.dll" "%PASTA%Microsoft.Web.WebView2.WinForms.dll" "%PASTA%WebView2Loader.dll" "%PASTA%Abrir Nitido PC.cmd" "%PASTA%LEIA-ME.txt" "%PASTA%LICENSE.txt" "%PASTA%.nitido-instalado" "%ESTE%" & rmdir "%PASTA%." 2>nul

:busy
rem A program that is closing takes a moment to let go of its file.
set /a TENTATIVAS+=1
if %TENTATIVAS% geq 15 goto :running
ping -n 2 127.0.0.1 >nul
goto :wait

:foreign
echo Esta pasta nao e uma instalacao do Nitido PC. Nada foi removido.
goto :end

:running
echo Feche o Nitido PC e execute a desinstalacao de novo.

:end
if not defined NITIDO_SEM_PAUSA pause
exit /b 1

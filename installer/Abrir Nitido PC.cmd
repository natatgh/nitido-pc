@echo off
title Nitido PC
echo Deixe esta janela aberta enquanto usar o painel. Feche-a para encerrar.
"%~dp0runtime\node.exe" "%~dp0app\src\start.js" %*
if errorlevel 1 pause

@echo off
title Instalar Nitido PC
"%~dp0runtime\node.exe" "%~dp0app\src\setup.js"
if not defined NITIDO_SEM_PAUSA pause

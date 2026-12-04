@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Instale o Node.js 22 ou mais recente e tente de novo.
  pause
  exit /b 1
)
node src\start.js

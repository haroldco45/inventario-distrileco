@echo off
title Inventario Distrileco
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando por primera vez...
  call npm install
)
node server.js
pause

@echo off
rem ============================================================
rem  Inventario Distrileco - arranque permanente
rem  Lo ejecuta la tarea programada al encender el servidor.
rem  Si la app se cae por cualquier motivo, se vuelve a levantar sola en 10 segundos.
rem ============================================================
cd /d "%~dp0"
:inicio
echo [%date% %time%] Arrancando Inventario Distrileco >> app.log
node server.js >> app.log 2>&1
echo [%date% %time%] La app se detuvo. Reinicia en 10 segundos >> app.log
timeout /t 10 /nobreak >nul
goto inicio

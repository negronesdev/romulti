@echo off
rem Abre o ROMulti a partir do código (precisa de "npm install" uma vez antes)
cd /d "%~dp0"
if exist "node_modules\electron\dist\electron.exe" (
  start "" "node_modules\electron\dist\electron.exe" .
) else (
  start "" "%USERPROFILE%\Documents\PokeidleMulti\node_modules\electron\dist\electron.exe" .
)

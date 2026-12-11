@echo off
rem Starts the web companion BFF against EveSharper (the C# emulator): no REST gateway, only the game port.
rem Accounts sign in with their real password, which the BFF keeps in memory only. Logs to data\bff.log.
rem Run it from anywhere; it works in the repo it lives in. It sets nothing: EVE_BACKEND (default evesharper),
rem EVEJS_GAME_HOST (default 127.0.0.1), EVEJS_GAME_PORT (default 26000) and EVEJS_PILOT_TRANSPORT (default gameport)
rem come from .env or the environment, and the server's own defaults are what EveSharper needs.
cd /d "%~dp0.."

if not exist data mkdir data
echo. >> data\bff.log
echo ===== [%date% %time%] BFF starting (EVE_BACKEND=%EVE_BACKEND%, game port %EVEJS_GAME_HOST%:%EVEJS_GAME_PORT%; unset = server default) ===== >> data\bff.log
node --env-file-if-exists=.env src/server.js >> data\bff.log 2>&1

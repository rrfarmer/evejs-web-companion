@echo off
setlocal
set "pwsh=pwsh.exe"
if exist "%ProgramFiles%\PowerShell\7\pwsh.exe" set "pwsh=%ProgramFiles%\PowerShell\7\pwsh.exe"
"%pwsh%" -NoProfile -File "%~dp0scripts\threejs.ps1" %*
exit /b %errorlevel%

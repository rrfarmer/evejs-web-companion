@echo off
setlocal DisableDelayedExpansion
title EvEJS Web Client - Client data

rem Step 1 of running the browser client in Docker. It decodes the parts of the
rem installed EVE Online client that only Windows can read. Run it once for each
rem client build: on the first setup, and after a client update.
rem
rem SetupWebClient.bat and StartWebClient.bat run it when it is due. Use this
rem when you start the container yourself.

for %%I in ("%~dp0.") do set "WEBPOC_REPO_ROOT=%%~fI"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%WEBPOC_REPO_ROOT%\tools\Setup\Prepare-ClientData.ps1" %*
set "WEBPOC_PREPARE_EXIT=%errorlevel%"

pause
exit /b %WEBPOC_PREPARE_EXIT%

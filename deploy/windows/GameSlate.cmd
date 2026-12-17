@echo off
rem GameSlate on a Windows laptop (docs/specs/windows.md, WINDOWS-13): starts GameSlate with the
rem Node, web app and plugins in this folder, and opens its phone link in the browser once it
rem listens. Closing this window stops GameSlate.
setlocal
set "HERE=%~dp0"
set "GAMESLATE_WEB_DIR=%HERE%web"
set "GAMESLATE_APP_DIR=%HERE:~0,-1%"
set "GAMESLATE_OPEN_PAGE=1"
rem The disc the setup picked, read from the account's own settings: a window opened before the
rem setup ran doesn't have it in its environment yet.
for /f "tokens=2,*" %%a in ('reg query HKCU\Environment /v GAMESLATE_NETCMD_DISC 2^>nul ^| findstr /i /c:"GAMESLATE_NETCMD_DISC"') do set "GAMESLATE_NETCMD_DISC=%%b"
title GameSlate
echo GameSlate is starting. Keep this window open while you play; close it to stop GameSlate.
echo.
"%HERE%node\node.exe" "%HERE%gameslate.mjs"
echo.
echo GameSlate has stopped.
pause

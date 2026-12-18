@echo off
rem GameSlate on a Windows laptop (docs/specs/windows.md, WINDOWS-13): starts GameSlate with the
rem Node, web app and plugins in app\, and opens its phone link in the browser once it listens.
rem Closing this window stops GameSlate. A build the PC checked waits in update\next; it is
rem swapped in here, before GameSlate starts, because a running build's files can't be replaced
rem (docs/specs/updates.md, UPDATES-16). Exit code 75 means "start again to install it".
rem No ( ) block holds a path: a folder named "GameSlate-2.4.0 (1)" would end it early.
setlocal
set "HERE=%~dp0"
set "GAMESLATE_WEB_DIR=%HERE%app\web"
set "GAMESLATE_APP_DIR=%HERE:~0,-1%"
set "GAMESLATE_OPEN_PAGE=1"
rem The disc the setup picked, read from the account's own settings: a window opened before the
rem setup ran doesn't have it in its environment yet.
for /f "tokens=2,*" %%a in ('reg query HKCU\Environment /v GAMESLATE_NETCMD_DISC 2^>nul ^| findstr /i /c:"GAMESLATE_NETCMD_DISC"') do set "GAMESLATE_NETCMD_DISC=%%b"
title GameSlate
echo GameSlate is starting. Keep this window open while you play; close it to stop GameSlate.
echo.

:start
if exist "%HERE%update\next\gameslate.mjs" call :swap
"%HERE%app\node\node.exe" "%HERE%app\gameslate.mjs"
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="75" goto stopped
echo.
echo GameSlate is installing an update and starting again.
set "GAMESLATE_OPEN_PAGE="
goto start

:stopped
echo.
echo GameSlate has stopped.
pause
exit /b %CODE%

rem Puts update\next in place of app, keeping app as update\previous. Any step that fails
rem leaves a build that runs in app.
:swap
if exist "%HERE%update\previous" rd /s /q "%HERE%update\previous"
if exist "%HERE%update\previous" goto swapwaits
set "TRIES=0"
:moveapp
move "%HERE%app" "%HERE%update\previous" >nul 2>nul
if not errorlevel 1 goto movenext
set /a TRIES+=1
if %TRIES% geq 3 goto swapwaits
ping -n 2 127.0.0.1 >nul
goto moveapp
:movenext
set "TRIES=0"
:movenextagain
move "%HERE%update\next" "%HERE%app" >nul 2>nul
if not errorlevel 1 goto swapdone
set /a TRIES+=1
if %TRIES% geq 3 goto swapback
ping -n 2 127.0.0.1 >nul
goto movenextagain
:swapback
move "%HERE%update\previous" "%HERE%app" >nul
if errorlevel 1 goto swaplost
echo The update couldn't be put in place: the build before it is back.
exit /b 1
:swaplost
echo The update couldn't be put in place, and the build before it couldn't be moved back.
echo Close GameSlate, then rename update\previous to app in GameSlate's folder.
pause
exit 1
:swapwaits
echo The update waits: the running build couldn't be moved aside.
exit /b 1
:swapdone
echo Installed the update.
exit /b 0

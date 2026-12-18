@echo off
rem GameSlate on a Windows laptop (docs/specs/windows-tray.md, docs/specs/windows.md WINDOWS-13).
rem Double-clicked, it starts itself again in Windows' own console host with no window
rem (conhost.exe --headless) and closes, so no window stays: GameSlate lives in the tray (TRAY-01).
rem The hidden copy (--hidden) starts GameSlate with the Node, web app and plugins in app\, and
rem writes everything to GameSlate.log here, the start before kept as GameSlate.previous.log
rem (TRAY-11). A build the PC checked waits in update\next; it is swapped in here, before
rem GameSlate starts, because a running build's files can't be replaced (docs/specs/updates.md,
rem UPDATES-16). Exit code 75 means "start again": an update to install, or the tray's Restart.
rem No ( ) block holds a path: a folder named "GameSlate-2.4.0 (1)" would end it early.
setlocal
set "HERE=%~dp0"
if "%~1"=="--hidden" goto hidden
if not exist "%HERE%app\gameslate.mjs" goto noapp
rem A GameSlate already on the port is opened in the browser, not started twice (TRAY-14):
rem 0 opened it, 10 nothing is there, 11 another program holds the port, 12 no answer to tell by.
set "GAMESLATE_APP_DIR=%HERE:~0,-1%"
"%HERE%app\node\node.exe" "%HERE%app\gameslate.mjs" open
set "OPEN=%ERRORLEVEL%"
if "%OPEN%"=="0" exit /b 0
if "%OPEN%"=="11" goto portheld
if "%OPEN%"=="12" goto portheld
if not "%OPEN%"=="10" goto nocheck
start "" "%SystemRoot%\System32\conhost.exe" --headless "%SystemRoot%\System32\cmd.exe" /d /c ""%~f0" --hidden"
if errorlevel 1 goto nohidden
exit /b 0

:nohidden
echo Windows wouldn't start GameSlate without a window (conhost.exe --headless). Tell us,
echo with your Windows version (Settings, System, About).
pause
exit /b 1

:portheld
rem `open` said what it found on the port
pause
exit /b 1

:nocheck
echo GameSlate couldn't check whether it's already running, or open it (exit code %OPEN%): the
echo lines above say why. Tell us, with them.
pause
exit /b 1

:noapp
echo GameSlate's app folder is missing from this folder. If an update was being put in place,
echo rename update\previous to app here, then start GameSlate again.
pause
exit /b 1

:hidden
set "KEPT=yes"
if exist "%HERE%GameSlate.log" move /y "%HERE%GameSlate.log" "%HERE%GameSlate.previous.log" >nul 2>nul || set "KEPT=no"
call :run >> "%HERE%GameSlate.log" 2>&1
exit /b %ERRORLEVEL%

:run
set "GAMESLATE_WEB_DIR=%HERE%app\web"
set "GAMESLATE_APP_DIR=%HERE:~0,-1%"
rem GameSlate opens its page in the browser by itself on its first start (TRAY-07)
if not defined GAMESLATE_OPEN_PAGE set "GAMESLATE_OPEN_PAGE=first-run"
rem The disc the setup picked, read from the account's own settings: a window opened before the
rem setup ran doesn't have it in its environment yet.
for /f "tokens=2,*" %%a in ('reg query HKCU\Environment /v GAMESLATE_NETCMD_DISC 2^>nul ^| findstr /i /c:"GAMESLATE_NETCMD_DISC"') do set "GAMESLATE_NETCMD_DISC=%%b"
echo GameSlate is starting (%DATE% %TIME%).
if "%KEPT%"=="no" echo The last start's log couldn't be kept as GameSlate.previous.log: this log goes on from it.

:start
if exist "%HERE%update\next\gameslate.mjs" call :swap
"%HERE%app\node\node.exe" "%HERE%app\gameslate.mjs"
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="75" goto stopped
echo.
echo GameSlate is starting again (%DATE% %TIME%).
goto start

:stopped
echo.
echo GameSlate has stopped (exit code %CODE%, %DATE% %TIME%).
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
rem No window to pause in: the next double-click says what to do (noapp)
:swaplost
echo The update couldn't be put in place, and the build before it couldn't be moved back.
echo Rename update\previous to app in GameSlate's folder.
exit 1
:swapwaits
echo The update waits: the running build couldn't be moved aside.
exit /b 1
:swapdone
echo Installed the update.
exit /b 0

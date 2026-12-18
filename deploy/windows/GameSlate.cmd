@echo off
rem GameSlate on a Windows laptop (docs/specs/windows-tray.md, docs/specs/windows.md WINDOWS-13).
rem Double-clicked, it starts itself again in Windows' own console host with no window
rem (conhost.exe --headless) and closes, so no window stays: GameSlate lives in the tray (TRAY-01).
rem The hidden copy (--hidden) starts GameSlate (app\GameSlate.exe: Node made into GameSlate's own
rem program, running app\gameslate.mjs beside it) with the web app and plugins in app\, and
rem writes everything to GameSlate.log here, the start before kept as GameSlate.previous.log
rem (TRAY-11). A build the PC checked waits in update\next; it is swapped in here, before
rem GameSlate starts, because a running build's files can't be replaced (docs/specs/updates.md,
rem UPDATES-16). Exit code 75 means "start again": an update to install, or the tray's Restart.
rem No ( ) block holds a path: a folder named "GameSlate-2.4.0 (1)" would end it early.
rem --open (the installer's shortcuts and its last page, docs/specs/windows-installer.md,
rem INSTALLER-04): open GameSlate's page in the browser on this start too, not only the first.
setlocal
set "HERE=%~dp0"
if "%~1"=="--hidden" goto hidden
if "%~1"=="--hidden-open" goto hiddenopen
set "HIDDEN=--hidden"
if "%~1"=="--open" set "HIDDEN=--hidden-open"
rem A 32-bit parent (the installer's "Run GameSlate now": Setup.exe is 32-bit) starts the 32-bit
rem cmd, where System32 is SysWOW64 and has no conhost.exe; Sysnative is the real System32 there
set "CONHOST=%SystemRoot%\System32\conhost.exe"
if defined PROCESSOR_ARCHITEW6432 set "CONHOST=%SystemRoot%\Sysnative\conhost.exe"
if not exist "%HERE%app\gameslate.mjs" goto noapp
if not exist "%HERE%app\GameSlate.exe" goto noapp
rem A GameSlate already on the port is opened in the browser, not started twice (TRAY-14):
rem 0 opened it, 10 nothing is there, 11 another program holds the port, 12 no answer to tell by.
set "GAMESLATE_APP_DIR=%HERE:~0,-1%"
"%HERE%app\GameSlate.exe" open
set "OPEN=%ERRORLEVEL%"
if "%OPEN%"=="0" exit /b 0
if "%OPEN%"=="11" goto portheld
if "%OPEN%"=="12" goto portheld
if not "%OPEN%"=="10" goto nocheck
start "" "%CONHOST%" --headless "%SystemRoot%\System32\cmd.exe" /d /c ""%~f0" %HIDDEN%"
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
echo GameSlate's app folder, or its GameSlate.exe, is missing from this folder. If an update was
echo being put in place, rename update\previous to app here, then start GameSlate again. If your
echo antivirus took GameSlate.exe away, restore it there, or install GameSlate again.
pause
exit /b 1

:hiddenopen
set "OPEN_NOW=yes"
:hidden
set "KEPT=yes"
if exist "%HERE%GameSlate.log" move /y "%HERE%GameSlate.log" "%HERE%GameSlate.previous.log" >nul 2>nul || set "KEPT=no"
call :run >> "%HERE%GameSlate.log" 2>&1
exit /b %ERRORLEVEL%

:run
set "GAMESLATE_WEB_DIR=%HERE%app\web"
set "GAMESLATE_APP_DIR=%HERE:~0,-1%"
rem GameSlate opens its page in the browser by itself on its first start (TRAY-07); with --open,
rem on this start as well, but not when the tray's Restart starts it again (INSTALLER-04)
if not defined GAMESLATE_OPEN_PAGE set "GAMESLATE_OPEN_PAGE=first-run"
set "OPEN_LATER=%GAMESLATE_OPEN_PAGE%"
if "%OPEN_NOW%"=="yes" set "GAMESLATE_OPEN_PAGE=1"
echo GameSlate is starting (%DATE% %TIME%).
if "%KEPT%"=="no" echo The last start's log couldn't be kept as GameSlate.previous.log: this log goes on from it.

:start
if exist "%HERE%update\next\gameslate.mjs" call :swap
"%HERE%app\GameSlate.exe"
set "CODE=%ERRORLEVEL%"
set "GAMESLATE_OPEN_PAGE=%OPEN_LATER%"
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

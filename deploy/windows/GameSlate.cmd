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
rem A swapped-in build's first start is a trial (update\trial), which its daemon ends by answering
rem its own /healthz; if its process ends first, the build before it is put back (UPDATES-21).
rem No ( ) block holds a path: a folder named "GameSlate-2.4.0 (1)" would end it early.
rem --open (the installer's shortcuts and its last page, docs/specs/windows-installer.md,
rem INSTALLER-04): open GameSlate's page in the browser on this start too, not only the first.
setlocal
set "HERE=%~dp0"
rem Each folder move is tried this many times, a second apart (about 30 s). A build that has just
rem ended stays held a few seconds more (antivirus reading its GameSlate.exe), and 3 tries gave a
rem broken update up unput-back on a CI runner (2026-12-19, UPDATES-21).
set "MOVE_TRIES=30"
if "%~1"=="--hidden" goto hidden
if "%~1"=="--hidden-open" goto hiddenopen
set "HIDDEN=--hidden"
if "%~1"=="--open" set "HIDDEN=--hidden-open"
rem A 32-bit parent (the installer's "Run GameSlate now": Setup.exe is 32-bit) starts the 32-bit
rem cmd, where System32 is SysWOW64 and has no conhost.exe; Sysnative is the real System32 there
set "CONHOST=%SystemRoot%\System32\conhost.exe"
if defined PROCESSOR_ARCHITEW6432 set "CONHOST=%SystemRoot%\Sysnative\conhost.exe"
rem a build put aside mid put back (a power cut): the hidden copy finishes putting it back
if exist "%HERE%update\trial" if exist "%HERE%update\previous\gameslate.mjs" goto starthidden
if not exist "%HERE%app\gameslate.mjs" goto noapp
if not exist "%HERE%app\GameSlate.exe" goto noapp
rem the build in app may be the one that didn't start, which can't answer `open` either
if exist "%HERE%update\trial" goto starthidden
rem A GameSlate already on the port is opened in the browser, not started twice (TRAY-14):
rem 0 opened it, 10 nothing is there, 11 another program holds the port, 12 no answer to tell by.
set "GAMESLATE_APP_DIR=%HERE:~0,-1%"
"%HERE%app\GameSlate.exe" open
set "OPEN=%ERRORLEVEL%"
if "%OPEN%"=="0" exit /b 0
if "%OPEN%"=="11" goto portheld
if "%OPEN%"=="12" goto portheld
if not "%OPEN%"=="10" goto nocheck
:starthidden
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
if not exist "%HERE%update\trial" goto swapcheck
rem a trial left from a start the launcher didn't see end (a shutdown, a sign-out)
echo An update's first start didn't finish last time.
call :putback
if errorlevel 1 goto putbackstopped
:swapcheck
if exist "%HERE%update\next\gameslate.mjs" call :swap
"%HERE%app\GameSlate.exe"
set "CODE=%ERRORLEVEL%"
set "GAMESLATE_OPEN_PAGE=%OPEN_LATER%"
if exist "%HERE%update\trial" goto trialfailed
if not "%CODE%"=="75" goto stopped
echo.
echo GameSlate is starting again (%DATE% %TIME%).
goto start

:stopped
echo.
echo GameSlate has stopped (exit code %CODE%, %DATE% %TIME%).
exit /b %CODE%

rem The build swapped in ended before it answered: no time limit, so a slow start is never one
:trialfailed
echo.
echo The update didn't start (exit code %CODE%, %DATE% %TIME%).
call :putback
if errorlevel 1 goto putbackstopped
goto start

:putbackstopped
echo GameSlate has stopped (%DATE% %TIME%).
exit /b 1

rem Puts update\previous back in place of the build in app, which goes to update\failed, and
rem leaves update\put-back for the build before to record (UPDATES-21, 25). Moves only these
rem folders, by these names. Fails (1) with nothing started when app can't be moved aside.
:putback
if exist "%HERE%update\previous\gameslate.mjs" goto putbackaside
del /q "%HERE%update\trial" >nul 2>nul
echo There's no build before it to put back (no update\previous): GameSlate starts the one in app.
exit /b 0
:putbackaside
rem app already put aside, by a put back a power cut stopped
if not exist "%HERE%app" goto putbacknote
rem a build an earlier put back left (the daemon removes it); if it's held, app goes inside it
if exist "%HERE%update\failed" rd /s /q "%HERE%update\failed"
set "TRIES=0"
:moveaside
move "%HERE%app" "%HERE%update\failed" >nul 2>nul
if not errorlevel 1 goto putbacknote
set /a TRIES+=1
echo PROBE move try %TRIES% failed
if %TRIES% geq %MOVE_TRIES% goto putbackwaits
ping -n 2 127.0.0.1 >nul
goto moveaside
:putbacknote
rem written before the move back, so a build put back by hand still records it
type nul > "%HERE%update\put-back" || echo update\put-back couldn't be written: Settings won't say the update was put back.
set "TRIES=0"
:moveprevious
move "%HERE%update\previous" "%HERE%app" >nul 2>nul
if not errorlevel 1 goto putbackdone
set /a TRIES+=1
echo PROBE move try %TRIES% failed
if %TRIES% geq %MOVE_TRIES% goto putbacklost
ping -n 2 127.0.0.1 >nul
goto moveprevious
:putbackdone
del /q "%HERE%update\trial" >nul 2>nul
echo The build before it was put back.
if not exist "%HERE%update\trial" exit /b 0
rem a mark that stays would take every stop, even Quit, for another failed start
echo update\trial couldn't be removed: GameSlate stops here. Delete update\trial, then start GameSlate.
exit /b 1
:putbackwaits
echo The build before it couldn't be put back: the update's folder (app) couldn't be moved aside.
echo GameSlate tries again at its next start.
exit /b 1
rem No window to pause in: the next double-click says what to do (noapp)
:putbacklost
echo The build before it couldn't be put back. Rename update\previous to app in GameSlate's folder.
exit /b 1

rem Puts update\next in place of app, keeping app as update\previous. Any step that fails
rem leaves a build that runs in app.
:swap
if exist "%HERE%update\previous" rd /s /q "%HERE%update\previous"
if exist "%HERE%update\previous" goto swapwaits
rem marked first: a build swapped in with no trial couldn't be put back (UPDATES-21)
type nul > "%HERE%update\trial" || goto swapnotrial
rem an earlier put back's note: that build had its start to record it
del /q "%HERE%update\put-back" >nul 2>nul
set "TRIES=0"
:moveapp
move "%HERE%app" "%HERE%update\previous" >nul 2>nul
if not errorlevel 1 goto movenext
set /a TRIES+=1
echo PROBE move try %TRIES% failed
if %TRIES% geq %MOVE_TRIES% goto swapwaits
ping -n 2 127.0.0.1 >nul
goto moveapp
:movenext
set "TRIES=0"
:movenextagain
move "%HERE%update\next" "%HERE%app" >nul 2>nul
if not errorlevel 1 goto swapdone
set /a TRIES+=1
echo PROBE move try %TRIES% failed
if %TRIES% geq %MOVE_TRIES% goto swapback
ping -n 2 127.0.0.1 >nul
goto movenextagain
:swapback
move "%HERE%update\previous" "%HERE%app" >nul
if errorlevel 1 goto swaplost
del /q "%HERE%update\trial" >nul 2>nul
echo The update couldn't be put in place: the build before it is back.
exit /b 1
rem No window to pause in: the next double-click says what to do (noapp)
:swaplost
rem no build was swapped in, so there is nothing to put back
del /q "%HERE%update\trial" >nul 2>nul
echo The update couldn't be put in place, and the build before it couldn't be moved back.
echo Rename update\previous to app in GameSlate's folder.
exit 1
:swapwaits
del /q "%HERE%update\trial" >nul 2>nul
echo The update waits: the running build couldn't be moved aside.
exit /b 1
:swapnotrial
echo The update waits: update\trial couldn't be written, so it couldn't be put back if it didn't start.
exit /b 1
:swapdone
rem its first start is a trial (marked above) until its daemon answers (UPDATES-21, 24)
echo Installed the update.
exit /b 0

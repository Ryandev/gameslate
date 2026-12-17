@echo off
rem GameSlate's setup (docs/specs/windows.md, WINDOWS-21): runs Setup-GameSlate.ps1 beside it.
rem The script isn't signed, and Windows marks every file unpacked from a downloaded zip, so
rem PowerShell's default policies (Restricted, RemoteSigned, AllSigned) refuse to run it, and
rem "Run with PowerShell" closes before the refusal can be read. -ExecutionPolicy Bypass lifts
rem that check for this one run only; a policy set by an organisation (Group Policy) still wins.
rem Extra arguments go to the script: Setup-GameSlate.cmd -Undo
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-GameSlate.ps1" %*
if errorlevel 1 (
    echo.
    echo The setup stopped with an error ^(above^).
    pause
)

@echo off
rem Double-click entry point: runs install.ps1 without changing the machine's execution policy.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
if errorlevel 1 echo. & echo Install failed - see the error above.
pause

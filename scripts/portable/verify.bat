@echo off
setlocal
call "%~dp0install.bat" --verify
set "result=%errorlevel%"
echo Verification exit code %result%.
pause
exit /b %result%

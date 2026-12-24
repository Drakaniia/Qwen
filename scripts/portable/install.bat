@echo off
setlocal
"%~dp0python\python.exe" -I -u "%~dp0install.py" %*
set "result=%errorlevel%"
if "%result%"=="0" if "%~1"=="" timeout /t 4 /nobreak >nul
if not "%result%"=="0" (
  if not "%result%"=="2" echo Check that you extracted the entire Qwin ZIP before starting setup.
  if "%~1"=="" pause
)
exit /b %result%

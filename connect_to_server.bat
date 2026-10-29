@echo off
setlocal EnableExtensions

cd /d "%~dp0"

if not exist "%~dp0tunnel-settings.bat" (
  echo [ОШИБКА] Не найден файл tunnel-settings.bat
  echo Положи его рядом с этим BAT-файлом.
  pause
  exit /b 1
)

call "%~dp0tunnel-settings.bat"

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0connect_to_server.ps1"
set "CONNECT_EXIT=%ERRORLEVEL%"
if not "%CONNECT_EXIT%"=="0" (
  echo Connection failed. See logs in the logs directory.
  pause
)
exit /b %CONNECT_EXIT%

@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 search_server.py
  if not errorlevel 1 exit /b 0
)
where python >nul 2>nul
if not errorlevel 1 (
  python search_server.py
  if not errorlevel 1 exit /b 0
)
echo Python 3 is required for full Yandex Music search.
echo Install: winget install -e --id Python.Python.3.12
pause

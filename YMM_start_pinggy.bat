@echo off
setlocal EnableExtensions

rem YMM Music: локальный сервер + публичный адрес через Pinggy
cd /d "%~dp0"
set "PROJECT_DIR=%~dp0"
set "PORT=8770"

echo.
echo ========================================
echo   YMM Music + Pinggy
 echo ========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ОШИБКА] Node.js не найден в PATH.
  echo Установите Node.js 18+ и запустите этот BAT снова.
  pause
  exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
  echo [ОШИБКА] npm не найден в PATH.
  pause
  exit /b 1
)

where ssh >nul 2>&1
if errorlevel 1 (
  echo [ОШИБКА] SSH-клиент не найден.
  echo В Windows установите Optional Feature: OpenSSH Client.
  pause
  exit /b 1
)

if not exist "%PROJECT_DIR%package.json" (
  echo [ОШИБКА] package.json не найден.
  echo Положите этот BAT в корень проекта рядом с package.json.
  pause
  exit /b 1
)

if not exist "%PROJECT_DIR%.env" if exist "%PROJECT_DIR%.env.example" (
  echo Создаю .env из .env.example...
  copy /Y "%PROJECT_DIR%.env.example" "%PROJECT_DIR%.env" >nul
)

if not exist "%PROJECT_DIR%node_modules" (
  echo Первый запуск: устанавливаю зависимости...
  call npm install
  if errorlevel 1 (
    echo [ОШИБКА] Не удалось установить зависимости.
    pause
    exit /b 1
  )
)

echo Запускаю локальный сервер на порту %PORT%...
start "YMM Server" /D "%PROJECT_DIR%" cmd /k "npm run web"

echo Жду запуск сервера...
timeout /t 3 /nobreak >nul

echo Запускаю Pinggy...
echo При первом запуске SSH может спросить: Are you sure? Ответьте yes.
start "Pinggy tunnel" cmd /k "ssh -p 443 -R0:127.0.0.1:%PORT% free.pinggy.io"

echo.
echo Публичный HTTPS-адрес появится в окне Pinggy.
echo Для Windows используется 127.0.0.1, это важно для SSH-туннеля Pinggy.
echo.
pause

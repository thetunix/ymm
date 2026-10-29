@echo off
setlocal EnableExtensions

rem YMM Music: локальный сервер + публичный адрес через ngrok
cd /d "%~dp0"
set "PROJECT_DIR=%~dp0"
set "PORT=8770"

echo.
echo ========================================
echo   YMM Music + ngrok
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
  echo Переустановите Node.js с включённым npm.
  pause
  exit /b 1
)

where ngrok >nul 2>&1
if errorlevel 1 (
  echo [ОШИБКА] ngrok не найден в PATH.
  echo Установите ngrok и добавьте его в PATH:
  echo https://ngrok.com/download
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

echo Запускаю ngrok...
start "ngrok" cmd /k "ngrok http %PORT%"

echo.
echo Готово. Публичный URL появится в окне ngrok.
echo Панель ngrok: http://127.0.0.1:4040
start "" "http://127.0.0.1:4040"

echo.
echo Если ngrok просит authtoken, один раз выполните:
echo ngrok config add-authtoken ВАШ_ТОКЕН
 echo.
pause

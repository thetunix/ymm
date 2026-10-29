@echo off
rem ============================================
rem Настройки reverse SSH-туннеля
rem Заполни значения после знака =
rem ============================================

rem Логин SSH на сервере
set "SSH_USER=root"

rem IP-адрес сервера
set "SERVER_IP=144.31.77.84"

rem SSH-порт сервера, обычно 22
set "SSH_PORT=2222"

rem Порт YMM на этом Windows-ПК
set "LOCAL_APP_PORT=8770"

rem Свободный внутренний порт на сервере
set "REMOTE_TUNNEL_PORT=18770"

rem Задержка перед повторным подключением, секунд
set "RECONNECT_DELAY=5"

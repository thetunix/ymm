# YMM app — Яндекс.Музыка + замены (веб, v0.1)

Приложение можно запускать и как обычный сайт, и как настольное приложение для Windows.

## Запуск

```powershell
# Сайт: http://localhost:8770
npm start

# Настольное Electron-приложение
npm run desktop

# Готовая папка приложения и установщик/zip
npm run desktop:package
npm run desktop:make
```

Electron сам запускает локальный сервер, если на порту `8770` ещё ничего нет. Окно открывается по центру размером `1280×800`, свободно изменяет размер, а кнопки окна встроены поверх интерфейса без отдельной верхней рамки. В стартовом окне масштаб равен `110%`, при увеличении окна он плавно растёт и на 2K-экране достигает `175%`.

Для подключения оболочки к уже опубликованному сайту укажи `YMM_ELECTRON_URL=https://адрес-сайта/` в `.env`.

Настоящий каталог Яндекс.Музыки через API + твои замены. Открывается в Safari на айфоне.

## Как работает
- Каждый входит по своему OAuth-токену Яндекса (свой каталог/подписка).
- Замены ОБЩИЕ — лежат на сервере, применяются для всех.
- Заменённый трек отдаётся с сервера; остальные — напрямую с Яндекса (get-file-info).

## Установка на VDS (Ubuntu)
```bash
# 1. нужен node >= 18
node -v || (curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -y nodejs)
# 2. распаковать в /opt/ymm-app
sudo mkdir -p /opt/ymm-app && sudo unzip -o ~/ymm-app.zip -d /opt/ymm-app
# (если unzip нет: sudo apt-get install -y unzip)
# 3. служба
sudo cp /opt/ymm-app/ymm-app.service /etc/systemd/system/ymm-app.service
sudo systemctl daemon-reload && sudo systemctl enable --now ymm-app
sudo systemctl status ymm-app --no-pager
# 4. открыть порт
sudo ufw allow 8770/tcp 2>/dev/null || true
```
Открой в Safari: `http://144.31.77.84:8770`

## Логи / отладка
```bash
journalctl -u ymm-app -f
curl http://127.0.0.1:8770/api/health
```

## Переменные окружения
- `YMM_PORT` (8770), `YMM_HOST` (0.0.0.0), `YMM_DATA_DIR` (./data)
- `YMM_MAX_UPLOAD_MB` (512), `YMM_DEBUG` (вкл, `0`=выкл)
- `YMM_SIGN_KEY` — ключ подписи get-file-info (можно переопределить, если Яндекс сменит)

## Где взять токен
Официальная OAuth-страница Яндекса или десктоп-клиент. Токен хранится только на твоём сервере (data/sessions.json).

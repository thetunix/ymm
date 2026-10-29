#!/usr/bin/env bash
# Авто-деплой YMM app на сервер.
# Использование: sudo bash deploy.sh [app.zip] [backup.zip]
set -e
APP_ZIP="${1:-/root/ymm-app-split.zip}"
BACKUP_ZIP="${2:-/root/ymm-backup-2026-07-19.zip}"
DEST=/opt/ymm-app
TMP=/tmp/ymm-deploy

echo "==> Распаковка приложения: $APP_ZIP"
rm -rf "$TMP"; mkdir -p "$TMP"
unzip -o "$APP_ZIP" -d "$TMP" >/dev/null

echo "==> Копирование в $DEST (данные в $DEST/data не трогаем)"
mkdir -p "$DEST/data"
cp -r "$TMP"/. "$DEST"/

if [ -f "$BACKUP_ZIP" ]; then
  echo "==> Ставлю бэкап как seed: $BACKUP_ZIP -> $DEST/data/seed-backup.zip"
  cp -f "$BACKUP_ZIP" "$DEST/data/seed-backup.zip"
  rm -f "$DEST/data/seed.done"   # чтобы seed переимпортировался
else
  echo "!! Бэкап $BACKUP_ZIP не найден — пропускаю seed"
fi

echo "==> Перезапуск сервиса"
systemctl restart ymm-app
sleep 1
systemctl --no-pager --lines=6 status ymm-app || true
echo "==> Готово. Логи: journalctl -u ymm-app -f"

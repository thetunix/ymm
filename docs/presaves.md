# Пресейвы

YMM отображает метаданные, которые Яндекс Музыка вернула текущему пользователю. Анонс приходит в `upcomingAlbum` страницы артиста. Его дата не является разрешением на воспроизведение: до подтверждения публикации переход в альбом и запуск треков недоступны.

Команды добавления и отмены пресейва выполняются для текущей авторизованной учётной записи только после нажатия кнопки. Список запрашивается с `includeUpcoming=true` и `includeReleased=true`; при добавлении указывается `likeAfterRelease=true`. Если запрос отклонён или сервис не подтвердил его, YMM не подменяет это локальным лайком. Содержимое списка не сохраняется в постоянном хранилище браузера.

Справка Яндекса: [предстоящий релиз](https://yandex.com/support/music-artists/ru/performers-and-copyright-holders/content-management/upcoming-release), [пресейвы](https://yandex.com/support/music-artists/ru/modules/presaves). Источники технического контракта (сторонние клиенты, не публичная гарантия Яндекса): [Python](https://github.com/MarshalX/yandex-music-api/blob/main/yandex_music/_client/presaves.py), [TypeScript](https://github.com/thedvxch/yandex-music/blob/20a054150560a32775dee79572828caf1963a3a8/src/methods/presaves.ts).

Проверки: `node --test tests/presaves.test.cjs` и `node tests/presaves.browser.cjs` с полностью синтетическими данными. Тесты не обращаются к Яндексу, не отправляют реальные пресейвы и не загружают аудио. Карточка будущего релиза была проверена и в официальном веб-клиенте. API не вернул анонимный JSON в проверенной сети; сквозной тест с записью в живой аккаунт не выполнялся.

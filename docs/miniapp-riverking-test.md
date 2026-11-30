# Тест Goaletto через RiverKing Test

Первый срез GOA-128/129 работает с тестовым ботом @PoGoVoteBot. Открытие из
личного меню Telegram передаёт подписанный запуск. Главная показывает название,
уровень лиги, баланс, болельщиков, вместимость и активный VIP действующего клуба.
Аккаунт без клуба может выбрать и подтвердить свободный клуб пятой лиги. Остальные сценарии
перечислены в [матрице паритета](miniapp-parity.md).

## Локальный запуск

Запустить из Goaletto с существующей локальной базой `goaletto` и применёнными
миграциями. Поднять HTTPS-туннель на отдельный порт Mini App.

```sh
cloudflared tunnel --url http://127.0.0.1:18766 --protocol http2 --no-autoupdate
```

Сохранить свежий webhook-секрет в закрытом файле вне репозитория и передать его
в `GOALETTO_MINIAPP_WEBHOOK_SECRET`. Запустить приложение с адресом,
который выдал cloudflared.

```sh
python -m goaletto.miniapp \
  --riverking-config "$HOME/Documents/Backups/RiverKing Test/config.properties" \
  --public-url "$GOALETTO_MINIAPP_PUBLIC_URL"
```

Приложение читает токен RiverKing Test и `ADMIN_TG_ID` из конфига. Доступ есть
у администратора RiverKing Test и тестовых аккаунтов из `GOALETTO_ALLOWED_TELEGRAM_IDS`.
Приложение принимает только токен указанного тестового бота и локальную
базу Goaletto в режиме development без production seal.

После запуска проверить страницу по HTTPS и ответ `401` на POST
`/telegram/webhook` без секрета. Для @PoGoVoteBot выполнить `setWebhook`
с URL `<HTTPS-адрес>/telegram/webhook`, тем же секретом, `allowed_updates=["message"]`
и `drop_pending_updates=false`. Через `setChatMenuButton` назначить общую
кнопку Goaletto с корневым HTTPS-адресом. Если личное меню администратора указывает
на прежний URL Goaletto, вернуть ему наследуемую кнопку через
`menu_button={"type":"default"}` с его `chat_id`.
Проверить оба адреса через `getWebhookInfo` и `getChatMenuButton`.
`/start` и обычные сообщения в личке получают ответ с кнопкой для разрешённых
аккаунтов. В параметре `--public-url` и в Telegram должен использоваться один адрес.

Временный URL доступен, пока на Mac работают приложение и cloudflared.
После смены адреса обновить оба параметра Telegram. Прежний webhook способен
удерживать входящие сообщения в очереди, даже когда новый сайт уже доступен.

## Контракт Mini App

- HTML, CSS, JavaScript и `GET /api/v1/home` используют один origin.
  Клиент передаёт `Authorization: Telegram <initData>` из Telegram SDK.
- Запуск проверяется сервером по токену бота и `auth_date` с максимальным
  возрастом один час. Сессия на этом этапе ограничена сроком подписи. Cookie
  и CORS отсутствуют. WebView повторно открывают после истечения подписи.
- `200` возвращает `locale` и `club` (объект или `null`). Идентичность
  менеджера берётся из подписи, клуб — из действующего владения. Баланс
  передаётся десятичной строкой для сохранения точности целого числа.
- `401 invalid_launch` требует снова открыть Mini App, `403 access_denied`
  означает отсутствие допуска, `503 unavailable` допускает повтор чтения.
  Ответы исключены из кэширования, access log сервера выключен.
- Чтение использует обычную проверку владения Goaletto. Оно не записывает
  игровое действие или аналитику и не продлевает аренду.
- `GET /api/v1/clubs?page=1` отдаёт готовые предложения клуба пятой лиги.
  `POST /api/v1/clubs/claim` принимает `club_id` и UUID `operation_id`, вызывает
  тот же транзакционный сервис выдачи клуба, что и бот. Повтор возвращает
  действующий клуб, исчезнувшее предложение возвращает `409 club_unavailable`.
  Бюджет и стартовый состав выдаёт сервер.

Порядок проверки подписи описан в
[документации Telegram](https://core.telegram.org/bots/webapps#validating-data-received-via-the-web-app).

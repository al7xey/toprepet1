# Бэкенд TopRepet (Django)

Сервер лежит в `backend/`. Фронтенд переключается на него переменной `VITE_API_URL`; для демонстрации нужен явный `VITE_API_MODE=demo` (или `pnpm build:e2e`). Адреса, поля и ошибки описаны в `frontend/src/new-design/api/contract.ts` и `types.ts`. Подробный разбор защиты и порядок обновления существующей базы — [backend-security.md](backend-security.md).

## Быстрый старт

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
export DEBUG=1
python manage.py migrate
python manage.py seed_demo          # демо-данные: olga@mail.ru, ekaterina@toprepet.ru, admin@toprepet.ru, пароль demo
python manage.py seed_study_demo    # разборы и короткие тесты на отдельной локальной БД
python manage.py runserver 8000
# в другом терминале, в корне репозитория:
VITE_API_URL=http://127.0.0.1:8000 pnpm dev
```

Тесты: `cd backend && python -m pytest`. Контрактные тесты (те же сценарии, что у мока, но против сервера на чистой базе): `bash backend/scripts/contract.sh` из корня репозитория.
Демо-каталог выгружается из фронтенда командой `EXPORT_DEMO=1 pnpm exec vitest run frontend/src/new-design/api/export-demo.test.ts` (файл `backend/tutors/fixtures/demo_tutors.json`).

## Переменные окружения

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `DEBUG` | `1` — разработка, `0` — прод | `0` |
| `SECRET_KEY` | секрет Django (в проде обязателен) | только для разработки |
| `ALLOWED_HOSTS` | домены API через запятую | `*` в разработке |
| `DATABASE_URL` | PostgreSQL обязателен в production; SQLite только для разработки | SQLite `db.sqlite3` при DEBUG=1 |
| `ALLOWED_ORIGINS` | точные адреса сайта с scheme/port (CORS и Origin) | localhost в разработке, пусто в production |
| `SITE_URL` | адрес сайта для ссылок в письмах | `http://localhost:5173` |
| `SESSION_COOKIE_DOMAIN` | необязателен; host-only cookie API достаточно для credentials fetch | пусто |
| `EMAIL_URL` | `smtp://user:pass@host` (STARTTLS, порт 587) или `smtps://user:pass@host` (TLS сразу, порт 465). Явный порт провайдера имеет приоритет | консоль только DEBUG; без SMTP production отвечает 503 |
| `DEFAULT_FROM_EMAIL` | отправитель писем | `TopRepet <noreply@toprepet.ru>` |
| `GIGACHAT_AUTH_KEY` | ключ авторизации GigaChat для помощника; только сервер, в браузер не уходит. Можно положить в `backend/.env` (файл не попадает в git, образец: `backend/.env.example`) | пусто: помощник отвечает по правилам и пишет, что нейросеть недоступна |
| `GIGACHAT_CA_BUNDLE` | путь к доверенному набору сертификатов; проверку TLS отключать нельзя | системное хранилище |
| `ASSISTANT_PHOTO_PROVIDER` | [Очередь фото и обязательный отдельный процесс](../backend/assistant/README.md), лимиты, срок очистки и проверка | `stub` только в DEBUG, иначе `disabled` |
| `PAYMENT_PROVIDER` | Игнорируется при запуске сайта. Имитация старых операций доступна только в pytest | disabled |
| `MEDIA_ROOT`, `MEDIA_URL` | публичные аватары | `backend/media`, `/media/` |
| `PRIVATE_MEDIA_ROOT` | приватные документы и вложения чата, вне web root | `backend/private-media` |
| `TRUSTED_PROXY_CIDRS` | адреса непосредственных доверенных прокси, через запятую | пусто |
| `DB_STATEMENT_TIMEOUT_MS`, `DB_LOCK_TIMEOUT_MS` | лимиты PostgreSQL в production; отдельное значение 0 для планового DDL | 5000, 3000 |
| `YANDEX_CLIENT_ID`, `YANDEX_CLIENT_SECRET` | вход через Яндекс ID (включится после доработки) | пусто |
| `HSTS_SUBDOMAINS`, `HSTS_PRELOAD` | `1`, когда все поддомены только по HTTPS | выкл. |

## Как устроено

- **Сессия и защита.** Вход создаёт httpOnly-cookie `toprepet_session` (`SameSite=Lax`, `Secure` в проде). Сайт `toprepet.ru` и API `api.toprepet.ru` для браузера — один «сайт», поэтому cookie ходит без CSRF-токена: небезопасные запросы принимаются только с известного `Origin` и только как JSON или multipart (`core/middleware.py`). Попытки входа ограничены (30 в минуту).
- **Ошибки.** Всегда `{ "message": "...", "code": "..." }`; `message` фронтенд показывает как есть. Нет входа — 401, нет прав — 403, чужие данные — 404.
- **Деньги.** [Размещение бесплатно](placement.md), без даты окончания. [За занятия платят преподавателю напрямую](direct-payments.md), комиссия сервиса 0 %. Решение по спору не перемещает деньги.
- **Платёжный слой.** Механизмы старого биллинга из `payments/providers.py` изолированы в тестах. Не включайте их для запуска: карты не добавляются, удержания и выплаты не выполняются, старые записи доступны для чтения. Владелец может удалить ранее сохранённую карту.
- **Фоновые задания.** `python manage.py run_jobs` раз в минуту (cron или отдельный контейнер `jobs` в `docker-compose.yml`): истёкшие неподтверждённые записи, автозавершение уроков без отметки, истёкшие заявки и очистка старых buckets лимитов.
- **Сброс пароля.** `POST /auth/password-reset` и `POST /auth/password-reset/confirm {token, password}`; frontend `/reset-password` принимает токен из ссылки.
- **Переписки.** `GET /conversations/:id/messages?before=:messageId&limit=100` — страница истории без изменения прочитанности. `POST /conversations/:id/read {throughMessageId}` — отдельное подтверждение чтения.
- **Документы.** Приватная выдача `/documents/:id/file`, отдельная модерация `/admin/documents/:id`. Перед включением обновлённого API остановите старые процессы записи, выполните `python manage.py migrate` (tutors 0011) и запустите новые. Существующие документы и новые загрузки начинают с версии 1, каждая замена увеличивает её. Оба решения требуют `expectedRevision` из поля `revision` в очереди. Без версии или при несовпадении сервер вернёт `409 document_changed` без изменения статуса. В старой вкладке перезагрузите страницу и заново проверьте файл. Фото чата доступны только участникам через `/conversations/:id/messages/:messageId/image`.

## Деплой

1. Сервер с Docker или Python 3.13, Postgres 16, домен `api.toprepet.ru`, HTTPS (nginx или Caddy перед gunicorn).
2. Переменные из таблицы выше; `DEBUG=0`, длинный `SECRET_KEY`.
3. Закрыть публичную выдачу старых документов, подготовить btree_gist и исторические данные, выполнить `python manage.py migrate`, `python manage.py secure_documents`, `python manage.py secure_chat_attachments`. Точный порядок — [backend-security.md](backend-security.md).
4. `python manage.py check --deploy --fail-level ERROR`; затем запуск `gunicorn config.wsgi:application` от непривилегированного пользователя и cron/контейнер с `run_jobs`. Администратор создаётся `python manage.py createsuperuser` с ролью admin автоматически.
5. Резервные копии БД и обоих каталогов media/private-media с проверкой восстановления. Проверять `/ready` и heartbeat фонового задания.
6. Во фронтенде при сборке задать `VITE_API_URL=https://api.toprepet.ru`.

CI собирает Dockerfile и проверяет непривилегированный UID. `docker-compose.yml` предназначен только для локальной разработки с DEBUG=1 и тестовым паролем БД. Из `backend/`:

```bash
docker compose run --rm api python manage.py migrate --noinput
docker compose up --build -d
```

Контейнер `photo-worker` запускает `process_photos` отдельно от API и `run_jobs`. У него и API одна PostgreSQL, одна заглушка без доступа к внешнему ИИ и один закрытый том `private-media`. Для боевого окружения нужны отдельные секреты, тома и настройки входящего трафика.

## Что нужно от владельца для боевого запуска

- Домен и сервер (или облако), SMTP для писем.
- Платёжные ключи и настройка выплат для бесплатного выпуска не нужны.
- Ключи Яндекс ID, S3-бакет для фото и документов.
- Решение по видеосвязи (Телемост/Zoom/Jitsi).


После аудита безопасный режим включён по умолчанию. Для локальных команд экспортируйте DEBUG=1; для сервера задайте SECRET_KEY и ALLOWED_HOSTS. В рабочем режиме платёжный провайдер отключён. Подробности изменений — hardening.md.

### Обновляемая карта сайта

HTTP-сборка публикует индекс `/sitemap.xml` с тремя файлами:
`/sitemap-static.xml` (витрина и блог), `/sitemap-live/profiles.xml` и `/sitemap-live/topics.xml` (публичные анкеты и разборы из Django).
На публичном HTTPS-хосте нужно направить `/sitemap-live/*` в Django, **не** в HTML-оболочку. В Vercel это правила для API TopRepet; при другом ingress перенесите эти правила в его конфигурацию вместе с точными SPA-маршрутами `/teachers/<id>`, `/learn/<subject>/<slug>`, `/learn`, `/assistant` и `/ready`.
Проверить с целевого домена: индекс и три карты возвращают XML; новая опубликованная анкета с активной учётной записью и живой разбор появляются без пересборки; снятие с публикации удаляет их из XML. Снятая анкета при открытии через SPA показывает «Анкета не найдена» и получает `noindex` после запуска клиента; это не серверный 404 на хосте со статической SPA-оболочкой. Демо-карта остаётся статической. До достижения 50 000 URL в одном динамическом файле его нужно разбить на части и обновить индекс; Django выдаёт предупреждение о достижении лимита.

Для проверяемого хоста запустите `node scripts/audit-seo-live.mjs https://<домен-фронтенда> --require-live` из корня проекта после установки Node-зависимостей (передайте реальный адрес вместо примера). Скрипт проверяет индекс, три XML-файла и перечисленные URL, не следует перенаправлениям и записывает результат в `outputs/seo-live-audit.json`. Для статической карты сохраняется проверка метаданных исходного HTML. Динамические URL в разделе `dynamic` проверяются **только по HTTP**, им нужна браузерная проверка после загрузки данных. Пустая карта анкет или разборов видна как `entries: 0`; это не доказательство корректной публикации. Режим `--require-live` требует индекс и непустые карты анкет и разборов; без него допустима статическая демо-карта. Даже успешный строгий прогон не проверяет публикацию и скрытие сущностей.

TR-023 проверяйте повторным запуском до и после публикации и скрытия заранее согласованных тестовых сущностей (для допустимой пустой карты на промежуточном шаге снимите флаг `--require-live`): нужные URL должны появиться и исчезнуть в соответствующих XML, а черновики не должны попадать в них. В браузере по прямой ссылке и после обновления проверяйте конкретную анкету/разбор и метаданные, а не только HTTP 200 SPA-оболочки. Тест скрипта не обращается к внешним адресам: `node --test scripts/audit-seo-live.test.mjs`.

### Избранное репетиторов

Ученик видит список на `/me/favorites`. API: `GET /me/favorites` возвращает открытые для каталога анкеты от недавно сохраненных к старым; `PUT /me/favorites/:id` сохраняет анкету, `DELETE /me/favorites/:id` убирает. Повторы не создают дубликатов, список привязан к текущему аккаунту. Запись на занятие, чат и публикация от этих действий не создаются.

# TopRepet backend

Django + DRF. Подробности — в [docs/backend.md](../docs/backend.md).

```bash
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
export DEBUG=1
python manage.py migrate && python manage.py seed_demo && python manage.py seed_study_demo && python manage.py runserver
python -m pytest
```

## Тестовые аккаунты

`python manage.py seed_demo` создаёт в локальной тестовой базе анкеты репетиторов и аккаунты для проверки ролей. Используйте команду только на изолированном стенде.

Файл базы `db.sqlite3` в git не хранится: после клонирования выполните `migrate` и `seed_demo`, и 10 анкет появятся снова.

## Помощник и GigaChat

Для [локального запуска](../README.md#ии-помощник-на-windows) скопируйте `.env.example` в `.env`, заполните только `GIGACHAT_AUTH_KEY` и из корня запустите `pnpm dev:ai`. Откройте `http://127.0.0.1:5173/assistant`. Ключ остаётся в Django: в браузер, git и паблик его не передавайте.

`pnpm dev:ai` подставляет лимит 6, модель `GigaChat-2-Pro` и обычный scope физлица `GIGACHAT_API_PERS`. Заданные значения из `backend/.env` важнее этих defaults, а переменные окружения важнее файла. Явный лимит `0` выключает внешние вызовы. Для другого типа ключа задайте выданный scope и модель, доступную вашему проекту. На обычном Django вне локального запуска лимит по умолчанию остаётся 0.

Проверка TLS обязательна. Если официальный сертификат не установлен в системе, настройте `GIGACHAT_CA_BUNDLE` с путём к PEM-набору по [документации GigaChat](https://developers.sber.ru/docs/ru/gigachat/certificates), затем перезапустите Django.

Гостевой текстовый чат: `POST /assistant/guest/messages` принимает `text` (1–1500 символов) и до шести предыдущих сообщений `history: [{role, text}]`. Историю хранит сам браузер: сервер не создаёт ни гостевой профиль, ни разговоры. На стороне GigaChat обработка определяется условиями провайдера. Фото и история аккаунта по-прежнему требуют входа.

Для гостя действуют общий бюджет `ASSISTANT_DAILY_PROVIDER_CALLS`, гостевой бюджет `ASSISTANT_GUEST_DAILY_CALLS` (по умолчанию 24 обращения к модели, не более половины общего бюджета) и часовой `ASSISTANT_GUEST_HOURLY_LIMIT` (5 запросов на сеть: IPv4 или IPv6 /64). Дневной бюджет считается по UTC. Хранятся только временные счётчики; заголовкам прокси доверяем лишь в `TRUSTED_PROXY_CIDRS`. При исчерпании лимита API вернёт 429, при отсутствии ключа/общего бюджета или недоступности модели — 503, без вымышленного ответа.

# TopRepet backend

Django + DRF. Подробности — в [docs/backend.md](../docs/backend.md).

```bash
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
export DEBUG=1
python manage.py migrate && python manage.py seed_demo && python manage.py seed_study_demo && python manage.py runserver
python -m pytest
```

## Тестовые аккаунты

`python manage.py seed_demo` создаёт в базе 10 тестовых репетиторов с анкетами и фото, ученика и администратора. Пароль у всех `demo`:

| Кто | Вход |
|---|---|
| ученик | `olga@mail.ru` |
| репетиторы | `anna@`, `dmitry@`, `ekaterina@`, `alexander@`, `maria@`, `mikhail@`, `viktoria@`, `artem@`, `olga@`, `sofia@` + `toprepet.ru` |
| администратор | `admin@toprepet.ru` |

Файл базы `db.sqlite3` в git не хранится: после клонирования выполните `migrate` и `seed_demo`, и 10 анкет появятся снова.

## Помощник и GigaChat

Помощник работает по понятным правилам всегда. Если на сервере задан `GIGACHAT_AUTH_KEY`, ответы формулирует GigaChat. Скопируйте `.env.example` в `.env` и вставьте ключ. Без ключа в чате будет написано, что нейросеть недоступна.

Гостевой текстовый чат: `POST /assistant/guest/messages` принимает `text` (1–1500 символов) и до шести предыдущих сообщений `history: [{role, text}]`. Историю хранит сам браузер: сервер не создаёт ни гостевой профиль, ни разговоры. На стороне GigaChat обработка определяется условиями провайдера. Фото и история аккаунта по-прежнему требуют входа.

Для гостя действуют общий бюджет `ASSISTANT_DAILY_PROVIDER_CALLS`, гостевой бюджет `ASSISTANT_GUEST_DAILY_CALLS` (по умолчанию 24 обращения к модели, не более половины общего бюджета) и часовой `ASSISTANT_GUEST_HOURLY_LIMIT` (5 запросов на сеть: IPv4 или IPv6 /64). Дневной бюджет считается по UTC. Хранятся только временные счётчики; заголовкам прокси доверяем лишь в `TRUSTED_PROXY_CIDRS`. При исчерпании лимита API вернёт 429, при отсутствии ключа/общего бюджета или недоступности модели — 503, без вымышленного ответа.

"""Настройки TopRepet. Всё, что отличается между машинами, берётся из переменных окружения (см. docs/backend.md)."""
import os
import sys
from pathlib import Path

import dj_database_url
from corsheaders.defaults import default_headers

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    """Локальные секреты лежат в backend/.env (файл в git не попадает). Переменные окружения важнее файла."""
    path = BASE_DIR / '.env'
    if not path.is_file():
        return
    for line in path.read_text(encoding='utf8').splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()


def env(name: str, default: str = '') -> str:
    return os.environ.get(name, default)


def env_list(name: str, default: str = '') -> list[str]:
    return [item.strip() for item in env(name, default).split(',') if item.strip()]


TESTING = 'pytest' in sys.modules
DEBUG = env('DEBUG', '1' if TESTING else '0') == '1'
SECRET_KEY = env('SECRET_KEY', 'dev-only-secret-key-change-me' if DEBUG else '')
if not SECRET_KEY:
    raise RuntimeError('Задайте SECRET_KEY')
ALLOWED_HOSTS = env_list('ALLOWED_HOSTS', '*' if DEBUG else '')

INSTALLED_APPS = [
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'corsheaders',
    'core',
    'accounts',
    'tutors',
    'lessons',
    'reviews',
    'requests_board',
    'chats',
    'payments',
    'notifications',
    'adminpanel',
    'assistant',
    'learning',
]

MIDDLEWARE = [
    'core.middleware.ProxyHeadersMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'core.middleware.ApiSecurityMiddleware',
    'core.middleware.OriginCheckMiddleware',
]

ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
TEMPLATES = [{
    'BACKEND': 'django.template.backends.django.DjangoTemplates',
    'DIRS': [],
    'APP_DIRS': True,
    'OPTIONS': {'context_processors': ['django.template.context_processors.request', 'django.contrib.auth.context_processors.auth']},
}]

# runserver uses short-lived request threads. A persistent connection held by
# a retired thread cannot serve the next browser request; close it at request
# end. Bounded production workers and management jobs retain their normal reuse.
_db_connection_age = 0 if sys.argv[1:2] == ['runserver'] else 60
DATABASES = {'default': dj_database_url.parse(env('DATABASE_URL', f'sqlite:///{BASE_DIR / "db.sqlite3"}'), conn_max_age=_db_connection_age)}
if DATABASES['default']['ENGINE'] == 'django.db.backends.sqlite3':
    # Local development only: acquire the write lock before reading in atomic blocks.
    DATABASES['default'].setdefault('OPTIONS', {}).update(transaction_mode='IMMEDIATE', timeout=5)
if not DEBUG and not TESTING:
    if DATABASES['default']['ENGINE'] != 'django.db.backends.postgresql':
        raise RuntimeError('Для рабочего сервера задайте PostgreSQL DATABASE_URL')
    options = DATABASES['default'].setdefault('OPTIONS', {})
    options.setdefault('connect_timeout', 5)
    statement_timeout = int(env('DB_STATEMENT_TIMEOUT_MS', '5000'))
    lock_timeout = int(env('DB_LOCK_TIMEOUT_MS', '3000'))
    options.setdefault('options', f'-c statement_timeout={statement_timeout} -c lock_timeout={lock_timeout}')
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
AUTH_USER_MODEL = 'accounts.User'
AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]
PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher'] if TESTING else ['django.contrib.auth.hashers.PBKDF2PasswordHasher']

LANGUAGE_CODE = 'ru'
TIME_ZONE = 'UTC'
USE_I18N = False
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
MEDIA_URL = env('MEDIA_URL', '/media/')
MEDIA_ROOT = Path(env('MEDIA_ROOT', str(BASE_DIR / 'media')))

# Сайт (toprepet.ru) и API (api.toprepet.ru) — один «сайт» для браузера, поэтому SameSite=Lax хватает.
FRONTEND_ORIGINS = env_list('ALLOWED_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5199,http://127.0.0.1:5199' if DEBUG else '')
CORS_ALLOWED_ORIGINS = FRONTEND_ORIGINS
CORS_ALLOW_CREDENTIALS = True
CORS_EXPOSE_HEADERS = ['Retry-After']
CORS_ALLOW_HEADERS = [*default_headers, 'idempotency-key']
SESSION_COOKIE_NAME = 'toprepet_session'
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_DOMAIN = env('SESSION_COOKIE_DOMAIN') or None
SESSION_COOKIE_AGE = 60 * 60 * 24 * 30
SECURE_SSL_REDIRECT = env('SECURE_SSL_REDIRECT', '0' if DEBUG else '1') == '1'
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SECURE_HSTS_SECONDS = 0 if DEBUG else 31536000
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
SECURE_HSTS_INCLUDE_SUBDOMAINS = env('HSTS_SUBDOMAINS') == '1'
SECURE_HSTS_PRELOAD = env('HSTS_PRELOAD') == '1'
# CSRF-токен не нужен: cookie SameSite=Lax + проверка Origin + только JSON/multipart (core.middleware.OriginCheckMiddleware).
SILENCED_SYSTEM_CHECKS = ['security.W003']

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['core.auth.SessionAuth'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_THROTTLE_CLASSES': ['core.throttling.DatabaseRateThrottle'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_PARSER_CLASSES': ['rest_framework.parsers.JSONParser', 'rest_framework.parsers.MultiPartParser'],
    'EXCEPTION_HANDLER': 'core.errors.exception_handler',
    'DEFAULT_THROTTLE_RATES': {
        'auth': '100000/min' if TESTING else env('AUTH_THROTTLE', '30/min'),
        'user': '100000/min' if TESTING else env('USER_THROTTLE', '600/min'),
        'anon': '100000/min' if TESTING else env('ANON_THROTTLE', '180/min'),
        'upload': '100000/min' if TESTING else env('UPLOAD_THROTTLE', '20/min'),
        'message': '100000/min' if TESTING else env('MESSAGE_THROTTLE', '60/min'),
        'report': '100000/min' if TESTING else env('REPORT_THROTTLE', '5/min'),
    },
}

# Почта: SMTP с STARTTLS (587) или с TLS с момента подключения (465).
_email = env('EMAIL_URL')
if _email:
    from urllib.parse import unquote, urlparse

    from django.core.exceptions import ImproperlyConfigured

    try:
        _u = urlparse(_email)
        _email_port = _u.port
        if (
            _u.scheme not in ('smtp', 'smtps')
            or not _u.hostname
            or any(c.isspace() for c in _u.hostname)
            or _email_port == 0
        ):
            raise ValueError
    except ValueError:
        # A misconfigured URL can contain credentials. Do not echo it in startup logs.
        raise ImproperlyConfigured('EMAIL_URL must use smtp:// or smtps:// with a valid host and port.') from None
    EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'
    EMAIL_HOST, EMAIL_PORT = _u.hostname, _email_port or (465 if _u.scheme == 'smtps' else 587)
    EMAIL_HOST_USER, EMAIL_HOST_PASSWORD = unquote(_u.username or ''), unquote(_u.password or '')
    EMAIL_USE_TLS = _u.scheme == 'smtp'
    EMAIL_USE_SSL = _u.scheme == 'smtps'
elif env('CONTRACT_TESTS') == '1':
    EMAIL_BACKEND = 'core.testmail.CaptureBackend'
elif DEBUG or TESTING:
    EMAIL_BACKEND = 'django.core.mail.backends.console.EmailBackend'
else:
    EMAIL_BACKEND = 'django.core.mail.backends.dummy.EmailBackend'
EMAIL_VERIFICATION_REQUIRED = env('EMAIL_VERIFICATION_REQUIRED', '0') == '1'
EMAIL_CONFIGURED = bool(_email) or DEBUG or TESTING
DEFAULT_FROM_EMAIL = env('DEFAULT_FROM_EMAIL', 'TopRepet <noreply@toprepet.ru>')
SITE_URL = env('SITE_URL', 'http://localhost:5173').rstrip('/')

# Урок оплачивают напрямую. Старый сценарий с картами доступен только в тестовой БД.
PAYMENT_PROVIDER = 'fake' if TESTING else 'disabled'
DIRECT_LESSON_PAYMENTS = not TESTING or env('DIRECT_LESSON_PAYMENTS', '0') == '1'
SERVICE_FEE = 0 if DIRECT_LESSON_PAYMENTS else 0.10
# Видеосвязь: пока одна общая ссылка-заглушка, на этапе подключения Телемоста/Zoom здесь будет создание комнаты на урок.
# Только для контрактных тестов фронтенда (CONTRACT_TESTS=1, только при DEBUG): отдаёт токен из последнего письма.
EXPOSE_TEST_ENDPOINTS = env('CONTRACT_TESTS') == '1' and DEBUG
YANDEX_CLIENT_ID = env('YANDEX_CLIENT_ID')
YANDEX_CLIENT_SECRET = env('YANDEX_CLIENT_SECRET')

LOGGING = {'version': 1, 'disable_existing_loggers': False, 'handlers': {'console': {'class': 'logging.StreamHandler'}}, 'root': {'handlers': ['console'], 'level': env('LOG_LEVEL', 'INFO')}}

# Application limits supplement (not replace) reverse proxy body/rate/time limits.
MAX_UPLOAD_BYTES = 10_000_000
MAX_JSON_BYTES = 256_000
DATA_UPLOAD_MAX_MEMORY_SIZE = MAX_JSON_BYTES
DATA_UPLOAD_MAX_NUMBER_FIELDS = 100
DATA_UPLOAD_MAX_NUMBER_FILES = 1
FILE_UPLOAD_MAX_MEMORY_SIZE = 128_000
FILE_UPLOAD_HANDLERS = ['core.uploads.BoundedUploadHandler', 'django.core.files.uploadhandler.MemoryFileUploadHandler', 'django.core.files.uploadhandler.TemporaryFileUploadHandler']
SECURE_REFERRER_POLICY = 'no-referrer'
EMAIL_TIMEOUT = 10

PRIVATE_MEDIA_ROOT = Path(env('PRIVATE_MEDIA_ROOT', str(BASE_DIR / 'private-media')))

TRUSTED_PROXY_CIDRS = env_list('TRUSTED_PROXY_CIDRS')


# ИИ-помощник: ключ GigaChat хранится только на сервере. В тестах модель не вызывается.
GIGACHAT_AUTH_KEY = '' if TESTING else env('GIGACHAT_AUTH_KEY')
GIGACHAT_SCOPE = env('GIGACHAT_SCOPE', 'GIGACHAT_API_PERS')
_LOCAL_AI_PREVIEW = (
    DEBUG and env('TOPREPET_LOCAL_AI_PREVIEW') == '1'
    and DATABASES['default']['ENGINE'] == 'django.db.backends.sqlite3'
    and DATABASES['default']['NAME'] == 'toprepet-local-preview.sqlite3'
)
GIGACHAT_MODEL = env('GIGACHAT_MODEL', 'GigaChat-2-Pro' if _LOCAL_AI_PREVIEW else 'GigaChat')
GIGACHAT_VISION_MODEL = env('GIGACHAT_VISION_MODEL', 'GigaChat-Pro')
GIGACHAT_CA_BUNDLE = env('GIGACHAT_CA_BUNDLE', '')
# Only the explicit loopback preview supplies a small default. Environment and backend/.env
# can still opt out with 0; ordinary Django environments require an explicit budget.
ASSISTANT_DAILY_PROVIDER_CALLS = int(env('ASSISTANT_DAILY_PROVIDER_CALLS', '6' if _LOCAL_AI_PREVIEW else '0'))
# Preserve the previous text limit by default; text and photos share this account ceiling.
ASSISTANT_GUEST_HOURLY_LIMIT = int(env('ASSISTANT_GUEST_HOURLY_LIMIT', '5'))
ASSISTANT_GUEST_DAILY_CALLS = int(env('ASSISTANT_GUEST_DAILY_CALLS', '24'))
ASSISTANT_ACCOUNT_HOURLY_LIMIT = int(env('ASSISTANT_ACCOUNT_HOURLY_LIMIT', '40'))

# Первый выпуск бесплатный. Старые переменные окружения не включают сроки или оплату.
# Симуляцию будущей подписки явно выбирают только изолированные pytest-тесты.
PLACEMENT_MODE = 'free'
PLACEMENT_MOCK_PRICE_RUB = 0
# Внешние вызовы по фото выключены до явного выбора провайдера и лимитов.
ASSISTANT_PHOTO_PROVIDER = env('ASSISTANT_PHOTO_PROVIDER', 'stub' if DEBUG else 'disabled')
ASSISTANT_PHOTO_MAX_AGE_SECONDS = int(env('ASSISTANT_PHOTO_MAX_AGE_SECONDS', '900' if DEBUG else '0'))
ASSISTANT_PHOTO_HOURLY_LIMIT = int(env('ASSISTANT_PHOTO_HOURLY_LIMIT', '5' if DEBUG else '0'))
ASSISTANT_PHOTO_DAILY_BUDGET = int(env('ASSISTANT_PHOTO_DAILY_BUDGET', '100' if DEBUG else '0'))

# Independent of the old placement simulator. Never accept test orders on live data.
PRO_SANDBOX = _LOCAL_AI_PREVIEW and not TESTING and env('TOPREPET_PREVIEW_PRO', '1') == '1'

# Keep commercial limits off until the full Plus launch is approved.
PLUS_PREVIEW = _LOCAL_AI_PREVIEW and not TESTING and env('TOPREPET_PREVIEW_PLUS', '1') == '1'

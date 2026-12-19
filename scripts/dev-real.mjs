// Запускает сайт вместе с настоящим сервером Django: так Ai-репет отвечает через GigaChat.
// Ключ берётся из backend/.env (GIGACHAT_AUTH_KEY). Запуск: pnpm dev:ai
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const backend = resolve(root, 'backend');
const apiPort = process.env.API_PORT ?? '8010';
const webPort = process.env.WEB_PORT ?? '5173';
const win = process.platform === 'win32';
const venvPath = resolve(backend, win ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const venvPython = existsSync(venvPath) ? venvPath : null;
const checkOnly = process.argv.includes('--check');
// The teaching fixtures must never be written to a database inherited from .env or a shell.
const env = {
  ...process.env, DEBUG: '1', PYTHONUTF8: '1',
  DJANGO_SETTINGS_MODULE: 'config.settings', TOPREPET_LOCAL_AI_PREVIEW: '1',
  DATABASE_URL: 'sqlite:///toprepet-local-preview.sqlite3', EMAIL_URL: '',
  ALLOWED_ORIGINS: `http://127.0.0.1:${webPort},http://localhost:${webPort}`,
};

const call = (program, args, extra = {}) => spawnSync(program, args, { cwd: backend, env, ...extra });
const canRun = (program, args, code) =>
  call(program, [...args, '-c', code], { stdio: 'ignore' }).status === 0;
const supportedPython = 'import sys; sys.exit(0 if sys.version_info >= (3, 13) else 1)';
const fail = (message) => { console.error(message); process.exit(1); };
const runChecked = (program, args, message) => {
  const result = call(program, args, { stdio: 'inherit' });
  if (result.status !== 0) fail(message);
};

if (venvPython && !canRun(venvPython, [], supportedPython)) {
  fail('В backend/.venv нужен Python 3.13 или новее. Переименуйте backend/.venv и запустите pnpm dev:ai заново.');
}
if (!venvPython) {
  const candidates = win ? [['py', ['-3.13']], ['python', []]] : [['python3.13', []], ['python3', []]];
  const selected = candidates.find(([program, args]) => canRun(program, args, supportedPython));
  if (!selected) fail('Не найден Python 3.13 или новее. Установите Python 3.13 и заново откройте терминал.');
  console.log('Создаю виртуальное окружение Python…');
  const [python, commandArgs] = selected;
  runChecked(python, [...commandArgs, '-m', 'venv', '.venv'],
    'Не удалось создать backend/.venv. Проверьте установку модуля venv для Python 3.13.');
}
if (!canRun(venvPath, [], 'import django, rest_framework, corsheaders, dj_database_url, PIL, psycopg, storages')) {
  console.log('Устанавливаю зависимости Django…');
  runChecked(venvPath, ['-m', 'pip', 'install', '-q', '-r', 'requirements.txt'],
    'Не удалось установить зависимости Django. Проверьте доступ к PyPI и повторите команду.');
}
const run = (args) => {
  const result = call(venvPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};
if (checkOnly) {
  run(['manage.py', 'check_gigachat', '--live']);
  process.exit(0);
}
run(['manage.py', 'migrate', '-v0']);
run(['manage.py', 'seed_demo']);
run(['manage.py', 'seed_study_demo', '--refresh-examples']);

const api = spawn(venvPath, ['manage.py', 'runserver', `127.0.0.1:${apiPort}`, '--noreload'], { cwd: backend, env, stdio: 'inherit' });
// Не передаём серверные переменные GigaChat в процесс Vite даже при запуске из shell.
const frontendEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIGACHAT_')));
const web = spawn(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', webPort, '--strictPort'], {
  cwd: root, stdio: 'inherit', env: { ...frontendEnv, VITE_API_URL: `http://127.0.0.1:${apiPort}` },
});
const stop = () => { api.kill(); web.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
api.on('exit', stop);
web.on('exit', stop);
console.log(`ИИ-помощник: http://127.0.0.1:${webPort}/assistant  Django: http://127.0.0.1:${apiPort}`);

// Запускает сайт вместе с настоящим сервером Django: так Ai-репет отвечает через GigaChat.
// Ключ берётся из backend/.env (GIGACHAT_AUTH_KEY). Запуск: pnpm dev:ai
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const backend = resolve(root, 'backend');
const apiPort = process.env.API_PORT ?? '8010';
const webPort = process.env.WEB_PORT ?? '5173';
const venvPython = [resolve(backend, '.venv/Scripts/python.exe'), resolve(backend, '.venv/bin/python')].find(existsSync);
const python = venvPython ?? (process.platform === 'win32' ? 'python' : 'python3');
// The teaching fixtures must never be written to a database inherited from .env or a shell.
const env = {
  ...process.env, DEBUG: '1', PYTHONUTF8: '1',
  DJANGO_SETTINGS_MODULE: 'config.settings', TOPREPET_LOCAL_AI_PREVIEW: '1',
  DATABASE_URL: 'sqlite:///toprepet-local-preview.sqlite3', EMAIL_URL: '',
  ALLOWED_ORIGINS: `http://127.0.0.1:${webPort},http://localhost:${webPort}`,
};

if (!venvPython) {
  console.log('Создаю виртуальное окружение и ставлю зависимости сервера…');
  spawnSync(python, ['-m', 'venv', '.venv'], { cwd: backend, stdio: 'inherit' });
  const created = [resolve(backend, '.venv/Scripts/python.exe'), resolve(backend, '.venv/bin/python')].find(existsSync);
  spawnSync(created, ['-m', 'pip', 'install', '-q', '-r', 'requirements-dev.txt'], { cwd: backend, stdio: 'inherit' });
  process.env.__VENV = created;
}
const py = venvPython ?? process.env.__VENV;
const run = (args) => {
  const result = spawnSync(py, args, { cwd: backend, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run(['manage.py', 'migrate', '-v0']);
run(['manage.py', 'seed_demo']);
run(['manage.py', 'seed_study_demo', '--refresh-examples']);

const api = spawn(py, ['manage.py', 'runserver', `127.0.0.1:${apiPort}`, '--noreload'], { cwd: backend, env, stdio: 'inherit' });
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

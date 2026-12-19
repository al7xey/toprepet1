import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

const launcher = process.env.TOPREPET_TEST_LAUNCHER || new URL('./dev-real.mjs', import.meta.url);

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'toprepet-launch-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['bin', 'scripts', 'backend']) mkdirSync(join(root, dir));
  copyFileSync(launcher, join(root, 'scripts', 'dev-real.mjs'));
  const log = join(root, 'calls');
  const write = (target, version, badInstall = false) => {
    const file = join(root, target);
    writeFileSync(file, `#!${process.execPath}
const fs = require('node:fs');
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify([process.argv[1].split('/').at(-1), ...a]) + '\\n');
if (a[0] === '-c') process.exit(a[1].includes('sys.version_info') ? ${version >= 13 ? 0 : 1} : (process.argv[1].includes('/.venv/') ? 1 : 0));
if (a[1] === 'venv') {
  fs.mkdirSync('.venv/bin', {recursive:true});
  fs.copyFileSync(process.argv[1], '.venv/bin/python');
}
if (a[1] === 'pip') process.exit(${badInstall ? 1 : 0});
`, { mode: 0o755 });
  };
  return {
    write,
    start: () => spawnSync(process.execPath, [join(root, 'scripts/dev-real.mjs'), '--check'], {
      env: { PATH: join(root, 'bin') }, timeout: 5000, encoding: 'utf8',
    }),
    calls: () => readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)),
  };
}

test('чистый запуск выбирает Python 3.13 и проверяет ключ без миграций', { skip: process.platform === 'win32' }, (t) => {
  const f = fixture(t);
  f.write('bin/python3', 12);
  f.write('bin/python3.13', 13);
  const r = f.start();
  assert.equal(r.status, 0, r.stderr);
  assert(f.calls().some(a => a[0] === 'python3.13' && a[2] === 'venv'));
  assert(f.calls().some(a => a[2] === 'pip' && a.at(-1) === 'requirements.txt'));
  assert(f.calls().some(a => a.slice(1).join(' ') === 'manage.py check_gigachat --live'));
  assert(!f.calls().some(a => /migrate|seed_demo/.test(a.join(' '))));
});

test('без Python 3.13 завершает запуск до установки с понятной ошибкой', { skip: process.platform === 'win32' }, (t) => {
  const f = fixture(t);
  f.write('bin/python3', 12);
  const r = f.start();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Не найден Python 3\.13/);
  assert(!f.calls().some(a => a[2] === 'venv'));
});

test('после ошибки pip не переходит к запуску Django', { skip: process.platform === 'win32' }, (t) => {
  const f = fixture(t);
  f.write('bin/python3.13', 13, true);
  f.write('bin/python3', 13, true);
  const r = f.start();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Не удалось установить зависимости Django/);
  assert(!f.calls().some(a => a.includes('manage.py')));
});

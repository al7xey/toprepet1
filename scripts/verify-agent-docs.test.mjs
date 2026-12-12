import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { verifyAgentDocs } from './verify-agent-docs.mjs';

const names = [
  'VISION.md',
  'ARCHITECTURE.md',
  'DESIGN.md',
  'STATUS.md',
  'PLAN.md',
  'REQUIREMENTS.md',
];
async function fixture(t, pick = names, extra = '') {
  const root = await mkdtemp(join(tmpdir(), 'tr-agent-docs-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  await Promise.all(
    names.map((name) =>
      writeFile(join(root, name), '# Документ\n## Где искать\n'),
    ),
  );
  await writeFile(
    join(root, 'AGENTS.md'),
    pick.map((name) => '[' + name + '](' + name + ')').join('\n') +
      '\n' +
      extra,
  );
  return root;
}

test('accepts existing entry documents and a Russian heading', async (t) => {
  const root = await fixture(
    t,
    names,
    '[Раздел](VISION.md#где-искать)\n[External](https://example.invalid)',
  );
  assert.deepEqual(await verifyAgentDocs(root), []);
});

test('rejects a typo in a local link and a missing entry document', async (t) => {
  const root = await fixture(
    t,
    names.filter((name) => name !== 'PLAN.md'),
    '[План](PLNA.md)',
  );
  const errors = await verifyAgentDocs(root);
  assert(errors.includes('PLNA.md: file not found'));
  assert(errors.includes('Missing a working link to PLAN.md'));
});

test('rejects a missing heading and links outside the repository', async (t) => {
  const root = await fixture(
    t,
    names,
    '[Раздел](VISION.md#нет-раздела)\n[Outside](../file.txt)',
  );
  const errors = await verifyAgentDocs(root);
  assert(errors.includes('VISION.md#нет-раздела: heading not found'));
  assert(errors.includes('../file.txt: points outside the repository'));
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = await readFile(new URL('../REQUIREMENTS.md', import.meta.url), 'utf8');
const entries = [...file.matchAll(/^- \[([ x])\] \*\*TR-(\d{3}) · (P[012]) · (.+)\*\*\r?\n  \*\*Приёмка \(([^)]+)\):\*\* (.+)$/gm)];
assert.deepEqual(entries.map(row => Number(row[2])), Array.from({ length: 100 }, (_, i) => i + 1));
const closed = entries.filter(row => row[1] === 'x');
const evidence = await readFile(new URL('../docs/requirements-progress.md', import.meta.url), 'utf8');
for (const row of closed) {
  assert.ok(evidence.includes(`TR-${row[2]}`), `Add concrete evidence for TR-${row[2]}`);
}
console.log(`TR-001–100: ${closed.length} закрыто, ${100 - closed.length} ещё открыто`);

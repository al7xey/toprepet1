import assert from 'node:assert/strict';
import test from 'node:test';
import { designEvidenceIndex } from './design-evidence-index.mjs';

const catalog = Array.from({ length: 8 }, (_, i) => `- **TRD-00${i + 1}** Example. Проверка: visible.`).join('\n');

test('links test titles, expands short ranges, deduplicates and never counts a comment', () => {
  const r = designEvidenceIndex(catalog, {
    'e2e/sample.spec.ts': [
      '// TRD-001 not proof',
      "test('TRD-002/004–005 + TRD-005: action', async () => {})",
      "test.describe('TRD-007 subgroup', () => {})",
    ].join('\n'),
  });
  assert.equal(r.criteria.length, 8);
  assert.deepEqual(r.invalid, []);
  assert.deepEqual(r.criteria.filter(x => x.pointers.length).map(x => [x.id, x.pointers]), [
    ['TRD-002', [{ file: 'e2e/sample.spec.ts', line: 2 }]],
    ['TRD-004', [{ file: 'e2e/sample.spec.ts', line: 2 }]],
    ['TRD-005', [{ file: 'e2e/sample.spec.ts', line: 2 }]],
    ['TRD-007', [{ file: 'e2e/sample.spec.ts', line: 3 }]],
  ]);
});

test('rejects unknown, reversed and overly broad pointers', () => {
  const r = designEvidenceIndex(catalog, { 'e2e/example.spec.ts': "test('TRD-007–002 TRD-001-499 TRD-009', () => {})" });
  assert.deepEqual(r.invalid.map(x => x.annotation), ['007–002', '001-499', 'TRD-009']);
  assert.ok(r.criteria.every(x => x.pointers.length === 0));
});

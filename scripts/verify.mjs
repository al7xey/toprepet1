// Root compatibility check. Selection is no longer a Redux slice and legacy
// directions now redirect to the catalog instead of sending a Telegram draft.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { designRouteCoverage } from './design-route-coverage.mjs';

const server = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
try {
  const {
    subjects,
    availableGrades,
    initialSelection,
    selectionDescription,
    legacyGoal,
    isGoal,
  } = await server.ssrLoadModule('/src/entities/lesson/index.ts');
  assert.ok(subjects.includes('Математика'));
  assert.ok(Object.values(legacyGoal).every(isGoal));
  assert.equal(Object.keys(legacyGoal).length, 7);
  for (const id of ['constructor', '__proto__']) {
    assert.equal(Object.hasOwn(legacyGoal, id), false);
  }
  assert.deepEqual(availableGrades('exam', 'Информатика', 'ЕГЭ'), ['10', '11']);
  assert.deepEqual(availableGrades('exam', 'Математика', 'ОГЭ'), ['8', '9']);
  assert.deepEqual(availableGrades('foundation', 'Подготовка к школе'), [
    'До школы',
  ]);
  assert.match(
    selectionDescription({
      ...initialSelection,
      goal: 'homework',
      subject: 'Математика',
      grade: '5',
    }),
    /Направление: Домашние задания[\s\S]*Предмет: Математика[\s\S]*Класс: 5 класс/,
  );

  const routes = new Set(
    (await designRouteCoverage()).map((row) => row.template),
  );
  for (const route of [
    '/direction/:id',
    '/teachers',
    '/teachers/:id',
    '/learn',
  ]) {
    assert.ok(routes.has(route), 'Missing public route: ' + route);
  }
  console.log(
    'PASS: Vite SSR entry, public lesson data, grades and current catalog routes.',
  );
} finally {
  await server.close();
}

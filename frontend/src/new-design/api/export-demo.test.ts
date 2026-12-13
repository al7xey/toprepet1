import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { staticTutors } from './mock';

/** Выгрузка тестовых анкет для `manage.py seed_demo`. Запуск: EXPORT_DEMO=1 pnpm exec vitest run frontend/src/new-design/api/export-demo.test.ts */
it.runIf(process.env.EXPORT_DEMO === '1')('exports demo tutors for the backend seed', () => {
  const tutors = staticTutors(true).map((t, index) => ({ ...t, sortOrder: index }));
  writeFileSync('backend/tutors/fixtures/demo_tutors.json', `${JSON.stringify(tutors, null, 2)}\n`);
});

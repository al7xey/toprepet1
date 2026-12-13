import { expect, it } from 'vitest';
import { createMockApi } from './mock';

it('TR-039: старый файл нельзя проверить вместо замены', async () => {
  const api = createMockApi();
  const pdf = new File(['%PDF-1.4\n%%EOF'], 'diploma.pdf', {
    type: 'application/pdf',
  });
  await api.login('ekaterina@toprepet.ru', 'demo');
  const first = await api.uploadDocument('Диплом', pdf);
  await api.login('admin@toprepet.ru', 'demo');
  await api.adminModerateDocument(
    first.id,
    false,
    'unreadable',
    '',
    first.revision,
  );
  await api.login('ekaterina@toprepet.ru', 'demo');
  const replaced = await api.replaceDocument(first.id, pdf);
  expect(replaced).toMatchObject({
    revision: 2,
    status: 'checking',
    id: first.id,
  });
  await api.login('admin@toprepet.ru', 'demo');
  await expect(
    api.adminModerateDocument(
      first.id,
      true,
      undefined,
      undefined,
      first.revision,
    ),
  ).rejects.toMatchObject({ status: 409, code: 'document_changed' });
  await expect(
    api.adminModerateDocument(
      first.id,
      false,
      'other',
      'Старая версия',
      first.revision,
    ),
  ).rejects.toMatchObject({ status: 409, code: 'document_changed' });
  await expect(
    api.adminModerateDocument(
      first.id,
      true,
      undefined,
      undefined,
      replaced.revision,
    ),
  ).resolves.toMatchObject({ status: 'approved' });
}, 10000);

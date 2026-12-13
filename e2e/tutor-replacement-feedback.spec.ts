import { test, expect } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });
test('Замена документа: ошибка рядом с файлом, повтор сохраняет результат', async ({
  page,
  baseURL,
}) => {
  test.skip(
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') ||
      !!process.env.E2E_API_URL,
    'Только локальная демоверсия',
  );
  await page
    .context()
    .route('**/*', (route) =>
      new URL(route.request().url()).origin === baseURL
        ? route.continue()
        : route.abort(),
    );
  await login(page, 'tutor');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const id = state.users.find(
      (u: { id: string }) => u.id === state.sessionUserId,
    ).tutorId;
    state.documents[id] = Array.from({ length: 12 }, (_, i) => ({
      id: 'doc-' + i,
      revision: 1,
      title: 'Диплом №' + (i + 1),
      status: i < 2 ? 'rejected' : 'approved',
      rejectionReason: i < 2 ? 'unreadable' : null,
    }));
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/tutor/documents#replace-doc-0');
  const first = page
    .locator('.trk-card')
    .filter({ has: page.getByText('Диплом №1', { exact: true }) });
  const input = first.locator('input[type=file]');
  await input.focus();
  await input.evaluate((element: HTMLInputElement) => {
    const data = new DataTransfer();
    data.items.add(
      new File([new Uint8Array(10_000_001)], 'diploma.pdf', {
        type: 'application/pdf',
      }),
    );
    element.files = data.files;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const error = page.getByText('Файл больше 10 МБ', { exact: true });
  await expect(error).toBeVisible();
  if (process.env.DOC_CAPTURE)
    await page.screenshot({ path: 'work/' + process.env.DOC_CAPTURE + '.png' });
  await expect(error).toBeInViewport({ ratio: 1, timeout: 1500 });
  await expect(first.getByRole('alert')).toContainText('Файл больше 10 МБ');
  await expect(
    first.locator('[tabindex="-1"]').filter({ has: error }),
  ).toBeFocused();
  await expectNoHorizontalScroll(page);
  await input.setInputFiles({
    name: 'diploma.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF'),
  });
  await expect(first).toContainText('На проверке');
  await expect(error).toHaveCount(0);
  await page.reload();
  await expect(first).toContainText('На проверке');
  await expect(page.getByText('Отклонён', { exact: true })).toHaveCount(1);
});

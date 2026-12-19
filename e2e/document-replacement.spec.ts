import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TR-039: решение из старой вкладки не меняет статус нового файла', async ({
  page: admin,
  browser,
  baseURL,
}, info) => {
  test.skip(
    !loopback.test(baseURL ?? '') || !loopback.test(api ?? ''),
    'Только изолированный Django со своими тестовыми файлами',
  );
  const owner = await browser.newContext({
    baseURL,
    viewport: admin.viewportSize(),
  });
  const tutor = await owner.newPage();
  const title =
    'Диплом ' +
    info.project.name +
    ' ' +
    info.repeatEachIndex +
    '-' +
    Date.now();
  const pdf = (version: number) => ({
    name: 'test.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% Документ ' + version + '\n%%EOF'),
  });
  try {
    for (const context of [tutor.context(), admin.context()]) {
      await context.route('**/*', (route) =>
        [baseURL, api].includes(new URL(route.request().url()).origin)
          ? route.continue()
          : route.abort(),
      );
    }
    await login(tutor, 'tutor');
    await tutor.goto('/tutor/documents');
    await tutor.getByLabel('Название документа (необязательно)').fill(title);
    await tutor.locator('input[type=file]').first().setInputFiles(pdf(1));
    const own = tutor.locator('.trk-card').filter({ hasText: title });
    await expect(own.getByText('На проверке', { exact: true })).toBeVisible();

    await login(admin, 'admin');
    await admin.getByRole('link', { name: 'Документы', exact: true }).click();
    const card = admin.locator('.trk-card').filter({ hasText: title });
    const approve = card.getByRole('button', { name: 'Подтвердить документ' });
    await expect(approve).toBeVisible();
    const url = await card
      .getByRole('link', { name: 'Скачать документ' })
      .getAttribute('href');
    expect(await (await admin.request.get(url!)).body()).toEqual(pdf(1).buffer);
    const oldReject = await admin.context().newPage();
    await oldReject.goto('/admin/documents');
    const review = oldReject.locator('.trk-card').filter({ hasText: title });
    const reject = review.getByRole('button', { name: 'Отклонить документ' });
    await reject.click();
    await review.getByLabel('Причина отклонения').selectOption('other');
    await review.getByLabel('Что нужно исправить').fill('Старая версия');

    const second = await admin.context().newPage();
    await second.goto('/admin/documents');
    const current = second.locator('.trk-card').filter({ hasText: title });
    await current.getByRole('button', { name: 'Отклонить документ' }).click();
    await current.getByLabel('Причина отклонения').selectOption('unreadable');
    await current.getByRole('button', { name: 'Отклонить и сообщить' }).click();
    await expect(current.getByText('Отклонён', { exact: true })).toBeVisible();
    await second.close();
    await tutor.reload();
    await expect(own.getByText('Отклонён', { exact: true })).toBeVisible();
    await own.locator('input[type=file]').setInputFiles(pdf(2));
    await expect(own.getByText('На проверке', { exact: true })).toBeVisible();
    await approve.click();
    await expect(card.getByRole('alert')).toBeFocused();
    await expect(card.getByRole('alert')).toBeInViewport();
    await expect(card).toContainText('Документ заменён');
    await expect(approve).toHaveCount(0);
    await expectNoHorizontalScroll(admin);

    await review.getByRole('button', { name: 'Отклонить и сообщить' }).click();
    await expect(review.getByRole('alert')).toBeFocused();
    await expect(review).toContainText('Документ заменён');
    await review.getByRole('button', { name: 'Обновить документ' }).press('Enter');
    await expect(review.getByRole('link', { name: 'Скачать документ' })).toBeFocused();
    await reject.click();
    await expect(review.getByLabel('Причина отклонения')).toHaveValue('');
    await expect(review.getByLabel('Комментарий (необязательно)')).toHaveValue(
      '',
    );
    await oldReject.close();

    await tutor.reload();
    await expect(own.getByText('На проверке', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Обновить документ' }).press('Enter');
    await expect(card.getByRole('link', { name: 'Скачать документ' })).toBeFocused();
    await expect(approve).toBeVisible();
    const replacement = await card
      .getByRole('link', { name: 'Скачать документ' })
      .getAttribute('href');
    expect(await (await admin.request.get(replacement!)).body()).toEqual(
      pdf(2).buffer,
    );
    await approve.click();
    const decisionStatus = card.locator('[data-document-status]');
    await expect(decisionStatus).toHaveText('Проверен');
    await expect(decisionStatus).toBeFocused();
    await expect(decisionStatus).toBeInViewport({ ratio: 1 });
    await admin.reload();
    await expect(
      admin.getByRole('heading', { name: 'Проверка документов' }),
    ).toBeVisible();
    await expect(card).toHaveCount(0);
    await tutor.reload();
    await expect(own.getByText('Проверен', { exact: true })).toBeVisible();
  } finally {
    await owner.close();
  }
});

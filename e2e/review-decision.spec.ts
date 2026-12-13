import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TR-040: устаревшая вкладка не решает за новую редакцию, потеря ответа не ведёт к повтору', async ({
  browser,
  page,
  baseURL,
  viewport,
}, info) => {
  // Одна свежая БД на движок: урок l-4 доступен для одного отзыва.
  test.skip(
    info.project.name !== 'phone-compact',
    'Не повторяем отзыв для одного урока',
  );
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(
    !local.test(api ?? '') || !local.test(baseURL ?? ''),
    'Только изолированный Django с новым уроком l-4',
  );
  const original = 'Мне понравилось, я разобрался с темой на занятии.';
  const improved = 'Я научился находить вершину параболы и строить график.';
  await login(page, 'student');
  await page.goto('/me/lessons/l-4/review');
  await page.getByRole('radio', { name: /4 из 5/ }).check();
  await page.getByLabel('Ваш отзыв').fill(original);
  await page.getByRole('button', { name: 'Отправить отзыв' }).click();
  await expect(
    page.getByText('Сейчас он ждёт проверки.', { exact: false }),
  ).toBeVisible();
  const context = await browser.newContext({
    baseURL,
    viewport,
    isMobile: info.project.use.isMobile,
    hasTouch: info.project.use.hasTouch,
    reducedMotion: 'reduce',
  });
  try {
    const admin = await context.newPage();
    await login(admin, 'admin');
    await admin.goto('/admin/reviews');
    const stale = await context.newPage();
    await stale.goto('/admin/reviews');
    const old = stale.locator('.trk-card').filter({ hasText: original });
    await old.getByRole('button', { name: 'Нужна доработка' }).press('Enter');
    await old
      .getByLabel('Что нужно исправить')
      .fill('Замечание к первой версии.');
    const pending = admin.locator('.trk-card').filter({ hasText: original });
    await pending
      .getByRole('button', { name: 'Нужна доработка' })
      .press('Enter');
    await pending
      .getByLabel('Что нужно исправить')
      .fill('Напишите, какую тему вы разбирали.');
    await pending
      .getByRole('button', { name: 'Вернуть на доработку' })
      .press('Enter');
    await expect(pending).toHaveCount(0);
    await page.reload();
    await page.getByRole('link', { name: 'Исправить отзыв' }).click();
    await page.getByLabel('Ваш отзыв').fill(improved);
    await page
      .getByRole('button', { name: 'Отправить исправленный отзыв' })
      .click();
    await expect(
      page.getByText('Сейчас он ждёт проверки.', { exact: false }),
    ).toBeVisible();
    await stale.bringToFront();
    await old
      .getByRole('button', { name: 'Вернуть на доработку' })
      .press('Enter');
    const updated = stale.locator('.trk-card').filter({ hasText: improved });
    await expect(updated).toBeVisible();
    await expect(old).toHaveCount(0);
    await expect(updated.getByLabel('Что нужно исправить')).toHaveCount(0);
    await expect(updated.locator('[data-review-author]')).toBeFocused();
    await expect(updated.locator('[data-review-author]')).toBeInViewport();
    await expectNoHorizontalScroll(stale);
    expect(
      await (
        await page.request.get(api + '/tutors/ekaterina-morozova/reviews')
      ).json(),
    ).toEqual([]);
    let writes = 0;
    await stale.route(api + '/admin/reviews/*', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      writes++;
      const saved = await route.fetch();
      expect(saved.ok()).toBe(true);
      await route.abort();
    });
    await stale.route(api + '/reviews/*', (route) => route.abort(), {
      times: 1,
    });
    await updated.getByRole('button', { name: 'Опубликовать' }).press('Enter');
    const retry = updated.getByRole('button', { name: 'Проверить статус' });
    await expect(retry).toBeFocused();
    await expect(retry).toBeInViewport({ ratio: 1 });
    await expect(updated.getByRole('button')).toHaveCount(1);
    await expectNoHorizontalScroll(stale);
    await retry.press('Enter');
    await expect(stale.getByText('Очередь пуста')).toBeVisible();
    await expect(
      stale.getByRole('heading', { name: 'Отзывы на проверке' }),
    ).toBeFocused();
    await stale.reload();
    await expect(stale.getByText('Очередь пуста')).toBeVisible();
    expect(writes).toBe(1);
    expect(
      await (
        await page.request.get(api + '/tutors/ekaterina-morozova/reviews')
      ).json(),
    ).toEqual([
      expect.objectContaining({ text: improved, rating: 4, revision: 2 }),
    ]);
  } finally {
    await context.close();
  }
});

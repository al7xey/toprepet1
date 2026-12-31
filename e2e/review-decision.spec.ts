import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';
import type { Review } from '../frontend/src/new-design/api/types';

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
  const publicReviews = async (): Promise<Review[]> => {
    const response = await page.request.get(api + '/tutors/ekaterina-morozova/reviews');
    expect(response.status()).toBe(200);
    return response.json();
  };
  // The actual staging database includes published examples belonging to other
  // students. Moderating this lesson must neither expose its pending review nor
  // change or remove those existing published reviews.
  const publishedBefore = await publicReviews();
  expect(publishedBefore.length).toBeGreaterThan(0);
  expect(publishedBefore.every(review => review.status === 'published')).toBe(true);
  expect(publishedBefore).not.toContainEqual(expect.objectContaining({ lessonId: 'l-4' }));
  await page.goto('/me/lessons/l-4/review');
  await page.getByRole('radio', { name: /4 из 5/ }).check();
  await page.getByLabel('Ваш отзыв').fill(original);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(other.getByLabel('Ваш отзыв')).toBeVisible();
  const writesByStudent: string[] = [];
  await page.route(api + '/lessons/l-4/review', async (route) => {
    const method = route.request().method();
    if (method !== 'POST' && method !== 'PATCH') return route.continue();
    writesByStudent.push(method);
    // В первый раз запрос не дошёл. При ручном повторе и правке теряется лишь ответ.
    if (writesByStudent.length > 1) {
      const response = await route.fetch();
      expect(response.status()).toBe(method === 'POST' ? 201 : 200);
    }
    await route.abort();
  });
  const send = page.getByRole('button', { name: 'Отправить отзыв' });
  await send.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Ваш отзыв')).toHaveValue(original);
  await expect(page.getByRole('radio', { name: /4 из 5/ })).toBeChecked();
  await expectNoHorizontalScroll(page);
  expect(writesByStudent).toEqual(['POST']);
  await send.press('Enter');
  await expect(
    page.getByText('Сейчас он ждёт проверки.', { exact: false }),
  ).toBeVisible();
  // В соседней вкладке другой текст или другая оценка не считаются отправленными.
  const otherText = other.getByLabel('Ваш отзыв');
  const changedText = 'Мы вместе решили три задачи и обсудили ошибки.';
  const conflict = other.getByText('Отзыв уже оставлен', { exact: true });
  for (const [stars, content] of [[5, original], [4, changedText]] as const) {
    await other.getByRole('radio').nth(stars - 1).check();
    await otherText.fill(content);
    const checked = other.waitForResponse((response) =>
      response.url().startsWith(api + '/reviews/') && response.ok(),
    );
    await other.getByRole('button', { name: 'Отправить отзыв' }).press('Enter');
    await checked;
    await expect(conflict).toBeVisible();
    await expect(otherText).toHaveValue(content);
    await expect(other.getByRole('radio').nth(stars - 1)).toBeChecked();
  }
  await other.close();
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
    expect(writesByStudent).toEqual(['POST', 'POST', 'PATCH']);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await stale.bringToFront();
    const staleDecision = stale.waitForResponse(response =>
      response.url().startsWith(api + '/admin/reviews/') && response.request().method() === 'POST',
    );
    await old
      .getByRole('button', { name: 'Вернуть на доработку' })
      .press('Enter');
    expect((await staleDecision).status()).toBe(409);
    const updated = stale.locator('.trk-card').filter({ hasText: improved });
    await expect(updated).toBeVisible();
    await expect(old).toHaveCount(0);
    await expect(updated.getByLabel('Что нужно исправить')).toHaveCount(0);
    await expect(updated.locator('[data-review-author]')).toBeFocused();
    await expect(updated.locator('[data-review-author]')).toBeInViewport();
    await expectNoHorizontalScroll(stale);
    expect(await publicReviews()).toEqual(publishedBefore);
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
    const publishedAfter = await publicReviews();
    const target = publishedAfter.filter(review => review.lessonId === 'l-4');
    expect(target).toEqual([
      expect.objectContaining({ text: improved, rating: 4, revision: 2, status: 'published' }),
    ]);
    expect(publishedAfter.filter(review => review.lessonId !== 'l-4')).toEqual(publishedBefore);
  } finally {
    await context.close();
  }
});

test('Обновление находит новый отзыв, не отправляет решение и не теряет черновик', async ({ page, baseURL }) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api || !local.test(api) || !local.test(baseURL ?? ''), 'Только изолированный Django с синтетическим ответом очереди');
  const review = { id: 'check-queue', revision: 1, status: 'pending', lessonId: 'test-lesson', tutorId: 'test-tutor',
    tutorName: 'Тестовый репетитор', authorName: 'Тестовый ученик', rating: 5, text: 'Вместе решили задачу', createdAt: '2026-03-01T10:00:00Z' };
  let requests = 0;
  let decisions = 0;
  await page.route(api + '/admin/reviews', route => route.fulfill({ json: requests++ === 0 ? [] : [review] }));
  await page.route(api + '/admin/reviews/*', route => { decisions++; return route.abort(); });
  await login(page, 'admin');
  await page.goto('/admin/reviews');
  await expect(page.getByText('Очередь пуста', { exact: true })).toBeVisible();
  const refresh = page.getByRole('button', { name: 'Обновить очередь' });
  await refresh.click();
  await expect(page.getByText(review.text, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Нужна доработка' }).click();
  const reason = page.getByLabel('Что нужно исправить');
  await reason.fill('Уточните условие задачи');
  await refresh.click();
  await expect.poll(() => requests).toBe(3);
  await expect(reason).toHaveValue('Уточните условие задачи');
  expect(decisions).toBe(0);
});

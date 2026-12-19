import { expect, test } from '@playwright/test';

test('Оглавление и выбор cookies не скрывают фактическое состояние', async ({ page }) => {
  await page.goto('/legal/cookies/');
  const toc = page.getByRole('navigation', { name: 'Содержание документа' });
  await expect(toc).toBeVisible();
  await page.locator('.trk-cookie-result').waitFor();
  expect(await toc.locator('a[aria-current]').count()).toBe(0);
  await toc.getByRole('link').first().press('Enter');
  await expect(toc.locator('a[aria-current="location"]')).toHaveCount(1);

  const choices = page.getByRole('group', { name: 'Настройки аналитики' });
  const enable = choices.getByRole('button', { name: 'Включить аналитику' });
  const disable = choices.getByRole('button', { name: 'Отключить аналитику' });
  await expect(choices.locator('button[aria-pressed="false"]')).toHaveCount(2);
  await expect(page.locator('.trk-cookie-result')).toContainText('выбор ещё не сохранён');
  await enable.click();
  await expect(enable).toHaveAttribute('aria-pressed', 'true');
  await expect(disable).toHaveAttribute('aria-pressed', 'false');
  await disable.press('Enter');
  await expect(disable).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.trk-cookie-result')).toHaveText('Аналитика отключена.');
  await page.reload();
  await expect(disable).toHaveAttribute('aria-pressed', 'true');
});

test('Шаги, переход в каталог и FAQ преподавателей сохраняют иерархию', async ({ page }) => {
  await page.goto('/for-repetitor/');
  const header = page.locator('main > .trk-pagehead');
  await expect(header.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Создать анкету' })).toHaveAttribute('href', /signup\?role=tutor/);
  const steps = page.getByRole('region', { name: 'Как начать' });
  const cards = steps.locator('.trh-steps-cards > li');
  await expect(cards).toHaveCount(3);
  const a = (await cards.nth(0).boundingBox())!;
  const b = (await cards.nth(1).boundingBox())!;
  expect((await page.viewportSize())!.width >= 1024 ? Math.abs(a.y - b.y) < 1 : a.y <= b.y).toBe(true);
  const faq = page.getByRole('region', { name: 'Вопросы и ответы' });
  await faq.locator('summary').first().press('Enter');
  await expect(faq.locator('details[open]')).toHaveCount(1);
  await page.getByRole('link', { name: 'Все анкеты', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Репетиторы', exact: true })).toBeVisible();
});

test('В анкете два действия не конфликтуют, а опубликованный отзыв отделён от ответа', async ({ page }) => {
  await page.goto('/teachers/ekaterina-morozova/');
  await expect(page.getByRole('heading', { level: 1, name: 'Екатерина Морозова' })).toBeVisible();
  if ((await page.viewportSize())!.width <= 760) {
    await expect(page.locator('.trh-pf-sheet')).toHaveCSS('padding-top', '24px');
    expect(await page.locator('.trh-pf-sheet').evaluate(e => getComputedStyle(e, '::before').content)).toBe('none');
    const write = await page.getByRole('button', { name: 'Написать', exact: true }).boundingBox();
    const jump = await page.getByRole('button', { name: 'Расписание', exact: true }).boundingBox();
    expect(write).toBeTruthy();
    expect(jump).toBeTruthy();
    expect(Math.abs(write!.y - jump!.y)).toBeLessThan(3);
  }
  await page.getByRole('button', { name: /Отзывы:/ }).click();
  const review = page.locator('.pf-review-entry').first();
  await expect(review.locator('.pf-review-meta')).toContainText('Марина');
  await expect(review.locator('.pf-review-reply')).toContainText('Ответ репетитора');
  await expect(page.locator('#profile-reviews')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual((await page.viewportSize())!.width + 1);
});

test('Учебный индекс остаётся доступен в режиме высокого контраста', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/learn/');
  const topic = page.locator('.p-study-subject .p-study-index a').first();
  await expect(topic).toBeVisible();
  await topic.focus();
  await expect(topic).toBeFocused();
  expect((await topic.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await topic.press('Enter');
  await expect(page.locator('.p-study-topic h1')).toBeVisible();
});

test('Порядок каталога переносится отдельно от счётчика', async ({ page }) => {
  await page.goto('/teachers/?sort=price_asc');
  const summary = page.locator('.trh-catalog-summary');
  await expect(summary.locator('.trh-catalog-order')).toHaveText('Сначала дешевле');
  expect(await summary.locator('output').evaluate(e => getComputedStyle(e).flexWrap)).toBe('wrap');
});

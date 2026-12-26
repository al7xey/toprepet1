import { expect, test } from '@playwright/test';
import { login } from './helpers';

test.use({ viewport: { width: 320, height: 844 } });

test('разделы справки и лендинга не перебивают заголовок страницы', async ({ page }) => {
  for (const [url, sections] of [
    ['/help', '.p-help-contact,.p-help-faq'],
    ['/for-repetitor', '.p-tutors-steps,.p-tutors-showcase,.p-tutors-detail,.p-help-faq'],
  ]) {
    await page.goto(url);
    const title = page.locator('main h1');
    await expect(title).toBeVisible();
    const pageSize = await title.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
    const sizes = await page.locator(sections).getByRole('heading', { level: 2 }).evaluateAll(
      nodes => nodes.map(node => parseFloat(getComputedStyle(node).fontSize)),
    );
    expect(sizes.length).toBeGreaterThanOrEqual(2);
    expect(sizes.every(size => size < pageSize)).toBe(true);
  }
});

test('на компактном телефоне действие тестов не отнимает вторую строку', async ({ page }) => {
  await page.goto('/learn');
  const title = page.getByRole('heading', { name: 'Тестирование', level: 1 });
  const action = page.getByRole('link', { name: 'Спросить ИИ', exact: true });
  await expect(title).toBeVisible();
  await expect(action).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const a = (await title.boundingBox())!;
  const b = (await action.boundingBox())!;
  expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThan(3);
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
  expect(b.height).toBeGreaterThanOrEqual(44);
  await expect(action).toHaveAttribute('href', '/assistant');
  // Larger type may wrap; it must not overlap the text or create page overflow.
  await page.addStyleTag({ content: '.p-study-overview .trk-pagehead :is(h1,.btn){font-size:28px!important}' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('длинные действия в демо-кабинетах помещаются на одну строку', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Отдельные проверки настоящего API не используют демонстрационное состояние подготовки.');
  for (const [role, route, labels] of [
    ['student', '/me/practice', ['Открыть тесты']],
    ['tutor', '/tutor/students', ['Истории учеников', 'Материалы']],
  ] as const) {
    await login(page, role);
    await expect(page.getByRole('heading', { name: 'Профиль', exact: true })).toBeVisible();
    await page.goto(route);
    for (const label of labels) {
      const link = page.getByRole('link', { name: label, exact: true });
      await expect(link).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const lines = await link.evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
      });
      expect(lines, label).toBe(1);
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
  }
});

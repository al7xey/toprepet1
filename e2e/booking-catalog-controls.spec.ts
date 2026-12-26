import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const tutorId = 'ekaterina-morozova';

test('анкета без свободного времени сохраняет вход в запись и честный переход в чат', async ({ page, baseURL }, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Используется управляемое локальное расписание');
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL!).origin, route => route.abort());
  await login(page, 'student', 'demo', 25_000);
  await page.clock.setFixedTime(new Date('2026-12-21T17:00:00Z'));
  await page.evaluate(id => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    state.weeks[id] = { days: [] };
    state.exceptions[id] = [];
    const tutor = state.tutors.find((item: { id: string }) => item.id === id);
    tutor.durations = [60];
    tutor.introMinutes = 20;
    localStorage.setItem(key, JSON.stringify(state));
  }, tutorId);
  await page.goto('/teachers/' + tutorId, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('На ближайшие 14 дней нет свободного времени для урока такой длительности.')).toBeVisible();
  const proof = process.env.TOPREPET_CONTROLS_PROOF;
  if (proof) await page.locator('.trh-pf-scheduling').screenshot({ path: `${proof}/${info.project.name}-profile.png` });

  const booking = page.getByRole('link', { name: 'Записаться на урок', exact: true });
  const intro = page.getByRole('link', { name: 'Бесплатное знакомство', exact: true });
  await expect(booking).toBeVisible({ timeout: 5000 });
  for (const action of [booking, intro]) {
    expect(await action.locator('svg').count()).toBe(0);
    expect(await action.evaluate(el => Math.abs(el.getBoundingClientRect().width - el.parentElement!.getBoundingClientRect().width))).toBeLessThan(2);
  }
  for (const property of ['fontSize', 'fontWeight', 'lineHeight', 'paddingInlineStart', 'minHeight', 'borderTopLeftRadius'] as const) {
    expect(await booking.evaluate((element, key) => getComputedStyle(element)[key], property)).toBe(await intro.evaluate((element, key) => getComputedStyle(element)[key], property));
  }
  await booking.click();
  await expect(page.getByRole('heading', { name: 'Запись на урок', exact: true })).toBeVisible();
  const chat = page.getByRole('link', { name: 'Написать репетитору', exact: true });
  await expect(chat).toHaveAttribute('href', '/me/chats/new?tutor=' + tutorId);
  await expect(chat.locator('svg')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Записаться', exact: true })).toHaveCount(0);
  if (proof) await page.screenshot({ path: `${proof}/${info.project.name}-booking.png` });
});

test('фильтры и выбранные условия идут одной строкой, прокручиваются и по-прежнему снимаются', async ({ page, viewport, baseURL }, info) => {
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL!).origin, route => route.abort());
  const params = new URLSearchParams([
    ['subject', 'Математика'], ['subject', 'Английский язык'], ['subject', 'Информатика'],
    ['subject', 'Русский язык'], ['subject', 'Обществознание'], ['subject', 'Биология'],
    ['priceMax', '2500'], ['intro', '1'], ['ready', '1'],
  ]);
  await page.goto('/teachers?' + params, { waitUntil: 'domcontentloaded' });
  const filters = page.getByRole('region', { name: 'Фильтры каталога' });
  const intro = filters.getByRole('button', { name: 'Бесплатное знакомство', exact: true });
  await expect(intro).toHaveAttribute('aria-pressed', 'true');
  const conditions = page.locator('.trh-applied-filters');
  for (const rail of [filters, conditions]) {
    const alignment = await rail.evaluate(row => {
      const expected = document.querySelector('.trh-catalog-search')!.getBoundingClientRect();
      const actual = row.getBoundingClientRect();
      return Math.max(Math.abs(expected.left - actual.left), Math.abs(expected.right - actual.right));
    });
    expect(alignment, 'правая и левая границы ленты совпадают с поиском').toBeLessThan(1);
  }
  const proof = process.env.TOPREPET_CONTROLS_PROOF;
  if (proof) await page.locator('.trh-tools').screenshot({ path: `${proof}/${info.project.name}-catalog.png` });
  for (const row of [filters, conditions]) {
    const measurements = await row.evaluate(element => ({
      scrollWidth: element.scrollWidth,
      width: element.clientWidth,
      overflow: getComputedStyle(element).overflowX,
      nowrap: getComputedStyle(element).flexWrap,
      topSpread: Math.max(...Array.from(element.children, item => item.getBoundingClientRect().top)) -
        Math.min(...Array.from(element.children, item => item.getBoundingClientRect().top)),
    }));
    expect(measurements.nowrap).toBe('nowrap');
    expect(measurements.overflow).toBe('auto');
    expect(measurements.topSpread).toBeLessThan(2);
    if ((viewport?.width ?? 0) < 500) expect(measurements.scrollWidth).toBeGreaterThan(measurements.width);
  }
  await expect(intro).toHaveCSS('white-space', 'nowrap');
  await expectNoHorizontalScroll(page);
  const remove = page.getByRole('button', { name: 'Убрать фильтр: Бесплатное знакомство', exact: true });
  expect(await remove.textContent()).toBe('');
  await remove.focus();
  if ((viewport?.width ?? 0) < 500) await expect.poll(() => conditions.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await remove.press('Enter');
  await expect(page).toHaveURL(url => !url.searchParams.has('intro') && url.searchParams.get('ready') === '1' && url.searchParams.getAll('subject').length === 6);
  await expect(intro).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Убрать фильтр: Готовы помочь сейчас' })).toBeFocused();
});

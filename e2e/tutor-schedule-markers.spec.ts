import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('обозначения дат различимы по форме и совпадают с легендой', async ({ page, baseURL }, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Изолированное локальное демо');
  const origin = new URL(baseURL!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Даты', exact: true }).click();
  const day = (name: RegExp) => page.getByRole('button', { name });
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await day(/^16 января/).click();
  await page.getByRole('button', { name: 'Выходной', exact: true }).click();
  await save.click();
  await expect(day(/^16 января, выходной$/)).toBeVisible();
  await day(/^21 января/).click();
  await page.getByRole('button', { name: 'Заменить часы', exact: true }).click();
  await save.click();
  await expect(day(/^21 января, часы изменены$/)).toBeVisible();
  const month = page.locator('.trk-month');
  await expectNoHorizontalScroll(page);
  const proof = process.env.TOPREPET_SCHEDULE_MARKER_PROOF;
  if (proof) await month.screenshot({path: `${proof}-${info.project.name}-default.png`, animations: 'disabled'});
  await page.emulateMedia({ forcedColors: 'active' });
  if (proof) await month.screenshot({path: `${proof}-${info.project.name}-forced.png`, animations: 'disabled'});
  const shapes = await month.evaluate(el => ['regular', 'extra', 'off'].map(state => {
    const marker = el.querySelector('.trk-month-key.m-' + state)!;
    const day = el.querySelector('.trk-month-day.m-' + state)!;
    const shape = (style: CSSStyleDeclaration) => style.clipPath === 'none' ? style.borderTopLeftRadius : style.clipPath;
    return {
      legend: shape(getComputedStyle(marker)),
      date: shape(getComputedStyle(day, '::after')),
      dateColor: getComputedStyle(day, '::after').backgroundColor,
    };
  }));
  expect(shapes.map(x => x.date)).toEqual(shapes.map(x => x.legend));
  expect(new Set(shapes.map(x => x.date)).size).toBe(3);
  for (const shape of shapes) expect(shape.dateColor).not.toBe('rgba(0, 0, 0, 0)');
});

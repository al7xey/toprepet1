import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Нужны изолированные даты демо');

test('месячные даты сохраняют семь столбцов, общий радиус и один край выбора или фокуса', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  await page.setViewportSize(phone ? { width: 320, height: 480 } : { width: 1280, height: 600 });
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  if (phone) {
    await page.locator('.trk-tabbar a[href$="/tutor/account"]').tap();
    const shortcut = page.getByRole('link', { name: 'Расписание', exact: true });
    await shortcut.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await shortcut.tap();
  } else {
    await page.getByRole('main').getByRole('link', { name: 'Расписание', exact: true }).click();
  }
  await expect(page).toHaveURL(/\/tutor\/schedule/);

  const week = page.getByRole('tab', { name: 'Неделя', exact: true });
  await week.click();
  await week.press('ArrowRight');
  const dates = page.getByRole('tab', { name: 'Даты', exact: true });
  await expect(dates).toBeFocused();
  await expect(dates).toHaveAttribute('aria-selected', 'true');

  const month = page.locator('.trk-month-grid');
  await expect(month).toBeVisible();
  expect(await month.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(7);
  const day = month.getByRole('button', { name: /^16 января/ });
  const geometry = () => day.evaluate(el => {
    const css = getComputedStyle(el);
    const lens = el.parentElement!.querySelector('.trk-choice-optic')!;
    const { width, height } = el.getBoundingClientRect();
    return {
      radius: css.borderTopLeftRadius, token: css.getPropertyValue('--r-action').trim(),
      lensRadius: getComputedStyle(lens).borderTopLeftRadius, width, height,
    };
  });
  const before = await geometry();
  expect(before.radius).toBe(before.token);
  expect(before.lensRadius).toBe(before.radius);
  expect(before.width).toBeGreaterThanOrEqual(44);
  expect(before.height).toBeGreaterThanOrEqual(44);

  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(day).toHaveCSS('outline-style', 'none');
  await expect.poll(() => day.evaluate(el => (getComputedStyle(el).boxShadow.match(/inset/g) ?? []).length)).toBe(1);
  await expect.poll(() => day.evaluate(el => getComputedStyle(el).boxShadow)).toBe('rgb(48, 49, 57) 0px 0px 0px 2px inset');

  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(day).toBeFocused();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(day).toHaveCSS('outline-style', 'solid');
  await expect(day).toHaveCSS('box-shadow', 'none');
  expect(await day.evaluate(el => Number.parseFloat(getComputedStyle(el).outlineOffset))).toBeLessThan(0);
  expect(await geometry()).toEqual(before);
  await expect.poll(() => day.evaluate(el => {
    const { left, width, top, bottom } = el.getBoundingClientRect();
    const x = left + width / 2;
    return [top + 2, bottom - 2].every(y => el.contains(document.elementFromPoint(x, y)));
  })).toBe(true);
  await expectNoHorizontalScroll(page);

  await page.getByRole('button', { name: 'Следующий месяц', exact: true }).click();
  await expect(page.locator('.trk-month-title')).toHaveText('Февраль 2029');
  await expect(month.locator('[aria-pressed=true]')).toHaveCount(0);
});

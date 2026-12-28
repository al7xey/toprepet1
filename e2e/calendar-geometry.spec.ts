import { expect, test, type Locator } from '@playwright/test';
import { expectProfileScheduleOpen, login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

async function checkCells(cells: Locator) {
  await expect(cells.first()).toBeVisible();
  const boxes = await cells.evaluateAll((items) =>
    items.map((item) => {
      const style = getComputedStyle(item);
      const { x, y, width, height } = item.getBoundingClientRect();
      return {
        x,
        y,
        width,
        height,
        radius: style.borderTopLeftRadius,
        overflow: item.scrollWidth - item.clientWidth,
      };
    }),
  );
  for (const [index, box] of boxes.entries()) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(parseFloat(box.radius)).toBeGreaterThanOrEqual(12);
    expect(box.radius).toBe(boxes[0].radius);
    expect(box.overflow).toBeLessThanOrEqual(1);
    const prev = boxes[index - 1];
    if (prev && prev.y === box.y)
      expect(box.x).toBeGreaterThanOrEqual(prev.x + prev.width - 0.1);
  }
  return boxes;
}

const cellShape = ({ width, height, radius }: Awaited<ReturnType<typeof checkCells>>[number]) => ({ width, height, radius });

test('Анкета и запись: размеры и скругления не меняются при выборе с клавиатуры', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'student');
  await page.goto('/teachers/ekaterina-morozova/');
  await expectProfileScheduleOpen(page);
  const dates = page.locator('.trk-slots .date');
  const slots = page.locator('.trk-slots .slot');
  const dateShapes = (await checkCells(dates)).map(cellShape);
  await dates.first().press('ArrowRight');
  await expect(dates.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(dates.nth(1)).toBeFocused();
  const slotShapes = (await checkCells(slots)).map(cellShape);
  await slots.first().click();
  await expect(slots.first()).toHaveAttribute('aria-pressed', 'true');
  expect((await checkCells(dates)).map(cellShape)).toEqual(dateShapes);
  expect((await checkCells(slots)).map(cellShape)).toEqual(slotShapes);
  await expectNoHorizontalScroll(page);
  await dates.nth(1).press('End');
  await expect(dates.last()).toBeFocused();
  await expect(dates.last()).toHaveAttribute('aria-selected', 'true');
  await expect(slots.first()).toHaveAttribute('aria-pressed', 'false');
  await slots.first().click();
  const date = await dates.last().getAttribute('aria-label');
  const time = await slots.first().innerText();
  await page
    .locator('.trh-pf-booking')
    .getByRole('link', { name: 'Записаться на урок', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Запись на урок' }),
  ).toBeVisible();
  await expect(page.locator('.date[aria-selected=true]')).toHaveAttribute(
    'aria-label',
    date!,
  );
  await expect(page.locator('.slot[aria-pressed=true]')).toHaveText(time);
  await checkCells(dates);
  await checkCells(slots);
  await expectNoHorizontalScroll(page);
  // The selected day should stay in the horizontal viewport after opening booking, without forcing a page scroll.
  await expect
    .poll(
      () =>
        page.locator('.date[aria-selected=true]').evaluate((button) => {
          const bar = button.parentElement!.getBoundingClientRect();
          const day = button.getBoundingClientRect();
          return day.left >= bar.left - 1 && day.right <= bar.right + 1;
        }),
      { timeout: 2500 },
    )
    .toBe(true);
});
test('Расписание: интервалы недели и семь колонок дат без наложений', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  const todayRow = page.locator('.trk-tt-row[aria-current="date"]');
  await expect(todayRow).toHaveCount(1);
  const label = todayRow.locator('.trk-tt-day b');
  await expect(label).toHaveText('Сегодня');
  const dayLabels = page.locator('.trk-tt-day');
  await expect(dayLabels).toHaveCount(14);
  await expect(dayLabels.nth(0).locator('span')).toHaveText('15 января');
  await expect(dayLabels.nth(1).locator('span')).toHaveText('16 января');
  await expect(dayLabels.nth(2)).toHaveText(/^ср, 17 янв\.?$/);
  await expect(dayLabels.locator('span')).toHaveCount(2);

  expect(
    await label.evaluate((el) => getComputedStyle(el, '::after').content),
  ).toBe('none');
  await page.getByRole('tab', { name: 'Неделя', exact: true }).click();
  await checkCells(page.locator('.trk-hour select'));
  await page.getByRole('tab', { name: 'Даты', exact: true }).click();
  const today = page.locator('.trk-month-day[aria-current="date"]');
  await expect(today).toHaveCount(1);
  await expect(today).toHaveAccessibleName(/^15 января/);
  const monthCells = page.locator('.trk-month-day');
  const monthShapes = (await checkCells(monthCells)).map(cellShape);
  const date = page.getByRole('button', { name: /^16 января/ });
  await date.click();
  await expect(date).toHaveAttribute('aria-pressed', 'true');
  await expect(today).toHaveAccessibleName(/^15 января/);
  await expect(today).toHaveAttribute('aria-pressed', 'false');
  const days = await checkCells(monthCells);
  expect(days.map(cellShape)).toEqual(monthShapes);
  expect(days.filter((cell) => cell.y === days[0].y)).toHaveLength(7);
  await page
    .getByRole('button', { name: 'Заменить часы', exact: true })
    .click();
  await checkCells(page.locator('.trk-window .field.trk-input-box'));
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Следующий месяц' }).click();
  await expect(today).toHaveCount(0);
  await expect(page.locator('.trk-month-title')).toHaveText('Февраль 2029');
  await expect(page.locator('.trk-month-day[aria-pressed=true]')).toHaveCount(
    0,
  );
});


test('граница года видна в датах, не меняет форму капсул и не дублирует строку календаря', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-29T05:30:00Z'));
  await page.goto('/teachers/anna-sokolova/');
  await expectProfileScheduleOpen(page);
  const strip = page.getByRole('tablist', { name: 'День' });
  const dates = strip.getByRole('tab');
  const firstJanuary = strip.getByRole('tab', { name: /янв/ }).first();
  await expect(dates.first()).toContainText('дек');
  await expect(firstJanuary).toContainText('янв');
  const shapes = (await checkCells(dates)).map(cellShape);
  await firstJanuary.click();
  await expect(firstJanuary).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: /янв/ })).toBeVisible();
  expect((await checkCells(dates)).map(cellShape)).toEqual(shapes);
});

import { expect, test, type Locator } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

async function checkCells(cells: Locator, radius = 18) {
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
    expect(box.radius).toBe(`${radius}px`);
    expect(box.overflow).toBeLessThanOrEqual(1);
    const prev = boxes[index - 1];
    if (prev && prev.y === box.y)
      expect(box.x).toBeGreaterThanOrEqual(prev.x + prev.width - 0.1);
  }
  return boxes;
}

async function checkSelected(control: Locator) {
  const appearance = await control.evaluate((element) => {
    const css = getComputedStyle(element);
    return {
      background: css.backgroundColor,
      color: css.color,
      shadow: css.boxShadow,
    };
  });
  expect(appearance).toEqual({
    background: 'rgb(242, 106, 46)',
    color: 'rgb(255, 255, 255)',
    shadow: 'none',
  });
}

test('Анкета и запись: дни и время скруглены, доступны с клавиатуры', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'student');
  await page.goto('/teachers/ekaterina-morozova/');
  const dates = page.locator('.trk-slots .date');
  const slots = page.locator('.trk-slots .slot');
  await dates.first().press('ArrowRight');
  await expect(dates.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(dates.nth(1)).toBeFocused();
  await slots.first().click();
  await expect(slots.first()).toHaveAttribute('aria-pressed', 'true');
  await checkSelected(dates.nth(1));
  await checkSelected(slots.first());
  await expect(dates.first()).toHaveAttribute('aria-current', 'date');
  await expect(dates.first().locator('b')).toHaveCSS(
    'text-decoration-line',
    'underline',
  );
  await checkCells(dates);
  await checkCells(slots);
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
  await page.getByRole('tab', { name: 'Неделя', exact: true }).click();
  await checkCells(page.locator('.trk-hour select'), 12);
  await page.getByRole('tab', { name: 'Даты', exact: true }).click();
  const date = page.getByRole('button', { name: /^16 января/ });
  await date.click();
  await expect(date).toHaveAttribute('aria-pressed', 'true');
  await checkSelected(date);
  const today = page.locator('.trk-month-day[aria-current="date"]');
  await expect(today).toHaveText('15');
  await expect(today.locator('span')).toHaveCSS(
    'text-decoration-line',
    'underline',
  );
  await expect(today).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.trk-month-nav').last()).toHaveCSS(
    'border-radius',
    /50%|999px/,
  );
  const days = await checkCells(page.locator('.trk-month-day'));
  expect(days.filter((cell) => cell.y === days[0].y)).toHaveLength(7);
  await page
    .getByRole('button', { name: 'Заменить часы', exact: true })
    .click();
  await checkCells(page.locator('.trk-window .field.trk-input-box'), 12);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Следующий месяц' }).click();
  await expect(page.locator('.trk-month-title')).toHaveText('Февраль 2029');
  await expect(page.locator('.trk-month-day[aria-pressed=true]')).toHaveCount(
    0,
  );
});

test('День, рабочие часы и записи остаются в своих колонках, включая сегодня', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  const timetable = page.locator('.trk-timetable');
  await expect(timetable.getByRole('listitem')).toHaveCount(14);
  await expect(timetable.locator('[aria-current="date"]')).toContainText(
    'Сегодня',
  );
  await page.evaluate(() => document.fonts.ready);
  const layout = await timetable.evaluate((table) => {
    const bounds = table.getBoundingClientRect();
    const rows = [
      ...table.querySelectorAll('.trk-tt-row, .trk-tt-head'),
    ].filter((el) => el.clientHeight > 0);
    return {
      desktop: bounds.width >= 600,
      widths: rows.map((row) =>
        Math.abs(bounds.width - row.getBoundingClientRect().width),
      ),
      columns: rows.map((row) =>
        [...row.children].map((c) => c.getBoundingClientRect().x),
      ),
      clipped: rows.some((row) => row.scrollWidth > row.clientWidth + 1),
    };
  });
  expect(layout.clipped).toBe(false);
  for (const width of layout.widths) expect(width).toBeLessThan(1);
  for (const row of layout.columns) {
    for (let i = 0; i < (layout.desktop ? 3 : 2); i++)
      expect(Math.abs(row[i] - layout.columns[0][i])).toBeLessThan(1);
  }
  await expectNoHorizontalScroll(page);
  await timetable.getByRole('link').first().click();
  await expect(page).toHaveURL(/tutor\/lessons\//);
});

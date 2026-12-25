import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Isolated demo data');
const proof = process.env.DESKTOP_WORKBENCH_CAPTURE;

for (const width of [1024, 1440]) {
  test(`Weekly hours: quiet glass, consistent controls and draft actions ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Wide mouse layout');
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'tutor');
    await page.goto('/tutor/schedule?view=week');
    const days = page.locator('.msw-week .trk-weekday');
    await expect(days).toHaveCount(7);
    const monday = days.first();
    const selects = monday.locator('select');
    const toggle = monday.getByRole('button', { name: 'Другие интервалы', exact: true });
    const add = monday.getByRole('button', { name: 'Добавить время: 21:00–23:00' });
    await expect(selects).toHaveCount(2);
    if (proof) await page.screenshot({path: `${proof}/weekly-${width}.png`});
    await toggle.click();
    await monday.getByRole('button', { name: /Утро/ }).click();
    await expect(selects).toHaveCount(4);
    await expect(selects.first()).toHaveValue('09:00');
    const save = page.locator('.msw-save.is-dirty');
    await expect(save).toContainText('Есть несохранённые изменения');
    if (proof) await page.screenshot({path: `${proof}/weekly-dirty-${width}.png`});
    expect(await days.evaluateAll(nodes => nodes.every(node => getComputedStyle(node).boxShadow === 'none'))).toBe(true);
    expect(await selects.first().evaluate(node => {
      const css = getComputedStyle(node);
      return css.backgroundColor === 'rgba(0, 0, 0, 0)' && css.backgroundImage.includes('rgba');
    })).toBe(true);
    await expect(toggle).toHaveClass(/\bbtn\b/);
    const [a,t] = await Promise.all([add.boundingBox(), toggle.boundingBox()]);
    expect(Math.abs(a!.height - t!.height)).toBeLessThan(2);
    expect(await save.evaluate(node => {
      const css = getComputedStyle(node);
      return css.backgroundColor === 'rgba(0, 0, 0, 0)' && css.backgroundImage.includes('rgba') && css.backdropFilter.includes('blur');
    })).toBe(true);
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Сбросить изменения' }).click();
    await expect(selects).toHaveCount(2);
    await expect(selects.first()).toHaveValue('17:00');
  });

  test(`Admin cancellation facts use desktop width without hiding uncertainty ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Wide mouse layout');
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'admin');
    await page.goto('/admin/cancellations');
    const card = page.getByRole('article').first();
    await expect(card).toContainText('Время отмены неизвестно');
    await expect(card).toContainText('Отменил ученик');
    const facts = card.locator('.wr-cancel-facts > span');
    await expect(facts).toHaveCount(3);
    if (proof) await page.screenshot({path: `${proof}/cancellations-${width}.png`});
    const rows = await facts.evaluateAll(nodes => nodes.map(node => {
      const b = node.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width};
    }));
    expect(rows[1].y).toBeCloseTo(rows[0].y, 0);
    expect(rows[2].y).toBeCloseTo(rows[0].y, 0);
    expect(rows[1].x).toBeGreaterThan(rows[0].x+rows[0].w);
    expect(rows[2].x).toBeGreaterThan(rows[1].x+rows[1].w);
    await page.getByRole('button', { name: 'Обновить', exact: true }).click();
    await expect(card).toContainText('Время отмены неизвестно');
    await expectNoHorizontalScroll(page);
  });

  test(`Admin report search and list controls align and preserve filters ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Wide mouse layout');
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'admin');
    await page.goto('/admin/chat-reports');
    const field = page.getByLabel('Номер обращения');
    const button = page.getByRole('button', { name: 'Найти', exact: true });
    const resolved = page.getByRole('tab', { name: 'Рассмотренные' });
    await expect(resolved).toBeVisible();
    await expect(page.getByText('Жалоб в этом списке пока нет', { exact: true })).toBeVisible();
    if (proof) await page.screenshot({path: `${proof}/reports-${width}.png`});
    const inputBox = await field.locator('..').boundingBox();
    const [buttonBox, tabsBox] = await Promise.all([button.boundingBox(), page.getByRole('tablist').boundingBox()]);
    expect(Math.abs(inputBox!.height - buttonBox!.height)).toBeLessThan(2);
    if (width >= 1200) {
      expect(tabsBox!.x).toBeGreaterThan(buttonBox!.x+buttonBox!.width);
      expect(Math.abs(tabsBox!.y+tabsBox!.height-buttonBox!.y-buttonBox!.height)).toBeLessThan(2);
    }
    await resolved.click();
    await field.fill('synthetic-missing-report');
    await button.click();
    await expect(page.getByText('Жалоба с таким номером не найдена', { exact: true })).toBeVisible();
    await page.getByRole('button',{name:'Сбросить поиск'}).click();
    await expect(resolved).toHaveAttribute('aria-selected','true');
    await expectNoHorizontalScroll(page);
  });
}

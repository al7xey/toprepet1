import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Isolated demo data');

for (const width of [1024, 1440]) {
  test(`Tutor account rows share one surface on desktop ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Wide mouse layout');
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'tutor');
    await page.goto('/tutor/account');
    const sections = page.getByRole('main').getByRole('navigation', { name: 'Разделы кабинета', exact: true });
    const links = sections.getByRole('link');
    await expect(links).toHaveCount(10);
    const geometry = await links.evaluateAll(nodes => nodes.map(node => {
      const r = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { x: r.x, y: r.y, h: r.height, w: r.width, shadow: style.boxShadow, image: style.backgroundImage, color: style.backgroundColor };
    }));
    expect(geometry.every(g => g.shadow === 'none' && g.image === 'none' && g.color === 'rgba(0, 0, 0, 0)')).toBe(true);
    expect(geometry.every(g => g.h >= 44)).toBe(true);
    expect(geometry[0].y).toBeCloseTo(geometry[1].y, 0);
    expect(geometry[0].w).toBeCloseTo(geometry[1].w, 0);
    expect(geometry[2].y).toBeGreaterThan(geometry[0].y);
    await expectNoHorizontalScroll(page);
    await sections.getByRole('link', { name: 'Документы', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Документы', exact: true })).toBeVisible();
  });

  test(`Tutor request author and response align with card layout ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Wide mouse layout');
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'tutor');
    await page.goto('/tutor/requests');
    const card = page.getByRole('article').filter({ hasText: 'Помогите сыну с домашними заданиями по английскому.' });
    const author = card.locator('.trk-student');
    const action = card.getByRole('button', { name: 'Откликнуться', exact: true });
    await expect(action).toBeEnabled();
    const [personBox, actionBox] = await Promise.all([author.boundingBox(), action.boundingBox()]);
    if(width<1200){
      expect(actionBox!.x).toBeGreaterThanOrEqual(personBox!.x + personBox!.width-1);
      expect(Math.abs(personBox!.y + personBox!.height / 2 - actionBox!.y - actionBox!.height / 2)).toBeLessThan(2);
    }else{
      // The wide request feed uses two cards per row; the author and
      // full-width response are stacked inside the narrower card column.
      const feed=page.locator('.p-tutor-request-feed');
      expect(await feed.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
      const actions=await card.locator('.trk-actions').boundingBox();
      expect(actionBox!.y).toBeGreaterThanOrEqual(personBox!.y + personBox!.height - 1);
      expect(Math.abs(actionBox!.x-actions!.x)).toBeLessThan(2);
      expect(Math.abs(actionBox!.width-actions!.width)).toBeLessThan(2);
    }
    expect(actionBox!.height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalScroll(page);
    await action.click();
    const dialog = page.getByRole('dialog', { name: 'Отклик на заявку' });
    await expect(dialog.getByText('6 класс', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(action).toBeFocused();
  });
}

import { expect, test, type Locator } from '@playwright/test';
import { login } from './helpers';

function glass(element: Locator) {
  return element.evaluate(node => {
    const css = getComputedStyle(node);
    return { paint: css.backgroundImage, color: css.backgroundColor, optic: css.backdropFilter };
  });
}

for (const width of [1024, 1440]) {
  test(`Десктоп ${width}px: ширина рабочего места, стекло и возврат слева`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Мышь без мобильной эмуляции');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/teachers/');
    await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).click();
    const write = page.getByRole('button', { name: 'Написать', exact: true });
    await expect(write).toBeVisible();
    for (const control of [page.locator('.trh-public-nav > .hdr.surf').first(), write]) {
      const surface = await glass(control);
      expect(surface.paint).toContain('rgba');
      expect(surface.color).toBe('rgba(0, 0, 0, 0)');
      expect(surface.optic).toContain('blur');
    }
    await write.hover();
    expect((await glass(write)).paint).toContain('rgba');

    await login(page, 'tutor');
    await page.goto('/tutor/finance');
    await expect(page.getByRole('heading', { name: 'Размещение', exact: true })).toBeVisible();
    const main = page.locator('.trk-app-content > main');
    const space = await main.evaluate(node => ({ used: (node as HTMLElement).offsetWidth, available: node.parentElement!.clientWidth }));
    expect(space.used).toBeGreaterThan(520);
    expect(space.available - space.used).toBeLessThanOrEqual(1);

    await page.goto('/tutor/account/settings');
    await page.getByRole('button', { name: 'Личные данные', exact: true }).click();
    const back = page.getByRole('button', { name: 'Назад', exact: true });
    const title = page.getByRole('heading', { name: 'Личные данные', exact: true });
    const [backBox, titleBox] = await Promise.all([back.boundingBox(), title.boundingBox()]);
    expect(backBox!.x + backBox!.width).toBeLessThanOrEqual(titleBox!.x + 1);
    expect((await glass(back)).optic).toContain('blur');
    await back.click();
    await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
  });
}

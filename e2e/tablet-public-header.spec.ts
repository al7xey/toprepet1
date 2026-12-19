import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const width of [761, 768, 900, 960]) {
  test(`Публичная шапка ${width}px: меню доступно без наложений на главной и внутренних страницах`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Матрица на границе мобильной и десктопной шапок.');
    await page.setViewportSize({ width, height: 440 });
    await page.goto('/assistant');
    const trigger = page.getByRole('button', { name: 'Открыть меню', exact: true });
    const hdr = page.locator('.trh-public-nav header');
    await expect(trigger).toBeVisible();
    const logo = (await hdr.getByRole('link', { name: 'TopRepet, главная' }).boundingBox())!;
    const signIn = (await hdr.getByRole('link', { name: 'Войти', exact: true }).boundingBox())!;
    const menuButton = (await trigger.boundingBox())!;
    expect(logo.x + logo.width + 6).toBeLessThanOrEqual(signIn.x);
    expect(signIn.x + signIn.width + 6).toBeLessThanOrEqual(menuButton.x);
    await trigger.click();
    const menu = page.getByRole('dialog', { name: 'Меню сайта' });
    await expect(menu.getByRole('link', { name: 'Репетиторы' })).toBeVisible();
    await menu.getByRole('link', { name: 'Репетиторы' }).click();
    await expect(page).toHaveURL(/\/teachers\/?$/);
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.goto('/');
    await trigger.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(trigger).toBeHidden();
    await expect(hdr.getByRole('navigation', { name: 'Разделы сайта' })).toBeVisible();
  });
}

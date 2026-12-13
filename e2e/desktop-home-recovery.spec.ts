import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') {
  test.use({ browserName: 'webkit' });
}

for (const width of [768, 1024, 1440]) {
  test(`Главная на ${width}px: белая заявка сохраняет обводку, путь к разбору ниже`, async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== 'desktop',
      'Мобильные входы проверяются отдельно',
    );
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const header = page.locator('.trh-public-nav header');
    await expect(header).toHaveCSS('border-radius', '999px');
    await expect(header).toHaveCSS('height', '64px');
    await expect(header).toHaveCSS('border-top-width', '0px');
    expect(
      await header.evaluate((el) => getComputedStyle(el).boxShadow),
    ).not.toContain('inset');
    const hero = page.getByRole('region', {
      name: 'Найдите своего репетитора',
    });
    const main = hero.getByRole('link', {
      name: 'Найти репетитора',
      exact: true,
    });
    const request = hero.getByRole('link', {
      name: 'Создать заявку',
      exact: true,
    });
    const study = page.getByRole('link', { name: 'Разобраться с заданием' });
    await expect(main).toHaveAttribute('href', '/teachers');
    await expect(request).toHaveAttribute('href', '/me/requests/new');
    await expect(study).toHaveAttribute('href', '/learn');
    expect((await study.boundingBox())!.y).toBeGreaterThan(
      (await hero.boundingBox())!.y + (await hero.boundingBox())!.height,
    );
    await main.hover();
    await expect(main).toHaveCSS('box-shadow', 'none');
    await expect(main).toHaveCSS('color', 'rgb(255, 255, 255)');
    const rim = await request.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(rim).not.toBe('none');
    await request.hover();
    await expect(request).toHaveCSS('box-shadow', rim);
    await expect(request).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expectNoHorizontalScroll(page);
    await request.focus();
    await request.press('Enter');
    await expect(page).toHaveURL(/\/me\/requests\/new/);
  });
}

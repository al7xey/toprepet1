import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const [width, rail, columns] of [[1440, 1250, 2], [1920, 1490, 3]]) {
  test(`Каталог и библиотека используют широкий экран ${width}px, не растягивая чтение и чат`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Размер окна задаёт сценарий');
    await page.setViewportSize({ width, height: 915 });
    const main = page.getByRole('main');
    const header = page.locator('.trh-public-nav header');
    async function checkRails() {
      const [body, bar] = await Promise.all([main.boundingBox(), header.boundingBox()]);
      expect(body!.width).toBeCloseTo(rail, 0);
      expect(body!.width).toBeCloseTo(bar!.width, 0);
      expect(body!.x).toBeCloseTo(bar!.x, 0);
      await expectNoHorizontalScroll(page);
    }
    await page.goto('/teachers/');
    const first = page.locator('.trh-grid [data-tutor-id]').first();
    await expect(first).toBeVisible();
    await checkRails();
    expect((await first.boundingBox())!.width).toBeGreaterThan(width === 1920 ? 465 : 385);
    const search = page.locator('.trh-catalog-search .catalog-search-main');
    expect((await search.boundingBox())!.width).toBeGreaterThan(width === 1920 ? 890 : 780);
    await page.getByRole('searchbox').fill('Математика');
    await page.getByRole('searchbox').press('Enter');
    await expect(page).toHaveURL(/\bquery=/);
    await expect(page.getByRole('searchbox')).toHaveValue('Математика');

    await page.goto('/learn/');
    const library = page.locator('.p-study-library');
    await expect(library.locator('.p-study-subject').first()).toBeVisible();
    await checkRails();
    expect(await library.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(columns);
    await page.getByRole('searchbox', { name: 'Поиск по темам' }).fill('Проценты от числа');
    await page.getByRole('link', { name: 'Проценты от числа', exact: true }).click();
    const explanation = main.getByRole('article');
    await expect(explanation).toBeVisible();
    expect((await explanation.boundingBox())!.width).toBeLessThanOrEqual(880);
    await checkRails();

    await page.goto('/assistant/');
    const chat = page.getByRole('region', { name: 'Гостевой чат' });
    await expect(chat).toBeVisible();
    expect((await chat.boundingBox())!.width).toBeLessThanOrEqual(1056);
    await checkRails();
    await page.getByRole('button', { name: 'История', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'История гостевых чатов' })).toBeVisible();
    await page.getByRole('button', { name: 'К чату', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Сообщение помощнику' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'История', exact: true })).toBeFocused();
  });
}

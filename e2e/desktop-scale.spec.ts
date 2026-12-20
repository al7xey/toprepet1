import { expect, test } from '@playwright/test';

test('весь десктопный интерфейс увеличен, компактный режим не увеличен', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'Проверяет переключение режима с точным указателем');
  const nav = page.locator('.trh-public-nav > header');
  const action = nav.getByRole('link', { name: 'Войти', exact: true });
  const title = page.locator('#hero-title');
  await page.setViewportSize({ width: 1199, height: 900 });
  await page.goto('/');
  await expect(title).toBeVisible();
  expect(await page.locator('html').evaluate(node => Number(getComputedStyle(node).zoom))).toBe(1);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await action.boundingBox())!.height).toBeCloseTo(44 * 1.12, 1);
  expect((await nav.boundingBox())!.height).toBeCloseTo(64 * 1.12, 1);
  const titleScale = await title.evaluate(element => {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:fixed;inline-size:1em;visibility:hidden';
    element.append(probe);
    const scale = probe.getBoundingClientRect().width / parseFloat(getComputedStyle(element).fontSize);
    probe.remove();
    return scale;
  });
  expect(titleScale).toBeCloseTo(1.12, 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await action.boundingBox())!.height).toBe(44);
  expect((await nav.boundingBox())!.height).toBe(56);
});

test('фильтры каталога помещаются в невысокое окно с увеличенным интерфейсом', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'Проверяет широкое окно с точным указателем');
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/teachers/');
  const filter = page.getByRole('button', { name: 'Фильтры', exact: true });
  await filter.click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  await expect(dialog).toBeVisible();
  const { y, height } = (await dialog.boundingBox())!;
  expect(y).toBeGreaterThanOrEqual(0);
  expect(y + height).toBeLessThanOrEqual(600);
  await dialog.getByRole('button', { name: 'Английский язык', exact: true }).click();
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(filter).toBeFocused();
});

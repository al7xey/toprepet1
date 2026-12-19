import { expect, test } from '@playwright/test';

test('Главная: белые кнопки заявки, читаемые шаги и наглядный разбор', async ({ page }) => {
  await page.goto('/');
  const requests = page.getByRole('link', { name: 'Создать заявку', exact: true });
  await expect(requests).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  for (const request of await requests.all()) {
    await expect(request).toHaveAttribute('href', '/me/requests/new');
    await expect(request).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const { height, radius, fits } = await request.evaluate(el => ({
      height: el.clientHeight,
      radius: parseFloat(getComputedStyle(el).borderTopLeftRadius),
      fits: el.scrollWidth <= el.clientWidth + 1,
    }));
    expect(height).toBeGreaterThanOrEqual(44);
    expect(radius).toBeGreaterThanOrEqual(22);
    expect(fits).toBe(true);
  }

  const how = page.getByRole('region', { name: 'Как выбрать репетитора' });
  await how.scrollIntoViewIfNeeded();
  await expect(how.locator('li')).toHaveCount(3);
  const gaps = await how.evaluate(section => {
    const rect = (selector: string) => section.querySelector(selector)!.getBoundingClientRect();
    return {
      heading: rect('li').top - rect('h2').bottom,
      details: [...section.querySelectorAll('li')].map(step =>
        step.querySelector('p')!.getBoundingClientRect().top - step.querySelector('h3')!.getBoundingClientRect().bottom),
    };
  });
  expect(gaps.heading).toBeGreaterThanOrEqual(24);
  expect(Math.min(...gaps.details)).toBeGreaterThanOrEqual(10);
  await expect.poll(() => how.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  const example = page.locator('.p-home-example');
  const showcase = page.getByRole('region', { name: 'Репетиторы', exact: true });
  const tutorsBox = await showcase.boundingBox();
  const assistantBox = await page.locator('.p-home-assistant').boundingBox();
  expect(tutorsBox!.y + tutorsBox!.height).toBeLessThan(assistantBox!.y);
  await example.scrollIntoViewIfNeeded();
  await expect(example.locator('figcaption')).toHaveText('Как найти 15 % от 600?');
  await expect(example.locator('b')).toHaveText(['60', '30', '90']);
  const assistant = page.getByRole('link', { name: 'Открыть ИИ-помощника' });
  await expect(assistant).toHaveAttribute('href', '/assistant');
  // On tablets the diagram used to squeeze the action and subject names into fragments.
  const width = page.viewportSize()?.width;
  if (width && width >= 761 && width <= 959) {
    await expect(assistant).toHaveCSS('height', '48px');
    const subject = page.locator('.p-home-tutors .tutor-card-subject-tag').filter({ hasText: /^Математика$/ });
    await expect(subject.first()).toBeVisible();
    expect(await subject.first().evaluate(el => el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const learn = page.locator('.trh-hero').getByRole('link', { name: 'Разобраться с заданием' });
  await learn.press('Enter');
  await expect(page).toHaveURL(/\/learn\/?$/);
  await page.goBack();
  await requests.first().click();
  await expect(page).toHaveURL(/\/me\/requests\/new/);
});

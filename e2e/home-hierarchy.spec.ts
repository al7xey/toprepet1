import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('Главная: три учебных маршрута, каталог и читаемые шаги', async ({ page }) => {
  await page.goto('/');
  const paths = page.getByRole('navigation', { name: 'Помощь с учёбой' });
  const requests = paths.getByRole('link', { name: /^Создать заявку/ });
  const assistant = paths.getByRole('link', { name: /^ИИ-помощник/ });
  const learn = paths.getByRole('link', { name: /^Разборы заданий/ });
  await expect(paths.getByRole('link')).toHaveCount(3);
  await expect(requests).toHaveAttribute('href', '/me/requests/new');
  await expect(assistant).toHaveAttribute('href', '/assistant');
  await expect(learn).toHaveAttribute('href', '/learn');
  for (const item of [requests, assistant, learn]) {
    await expect(item).toBeVisible();
    expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await item.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }

  const how = page.getByRole('region', { name: 'Как это работает' });
  const showcase = page.getByRole('region', { name: 'Репетиторы', exact: true });
  const titles = how.getByRole('heading', { level: 3 });
  await expect(titles).toHaveCount(3);
  const catalogArrow = showcase.getByRole('link', { name: 'Все анкеты', exact: true });
  await expect(catalogArrow).toHaveAttribute('href', '/teachers');
  await expect(catalogArrow).toHaveText('');
  await expect(catalogArrow.locator('svg')).toBeVisible();
  await expect(catalogArrow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(catalogArrow).toHaveCSS('border-radius', '50%');
  const box = await catalogArrow.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(Math.abs(box!.width - box!.height)).toBeLessThan(1);
  const tutorsBox = await showcase.boundingBox();
  const howBox = await how.boundingBox();
  expect(tutorsBox!.y + tutorsBox!.height).toBeLessThanOrEqual(howBox!.y);
  const steps = await how.getByRole('listitem').evaluateAll(items => items.map(step => ({
    title: step.querySelector('h3')!.textContent!.trim(),
    detail: step.querySelector('p')!.textContent!.trim(),
    gap: step.querySelector('p')!.getBoundingClientRect().top - step.querySelector('h3')!.getBoundingClientRect().bottom,
  })));
  expect(steps).toHaveLength(3);
  for (const { title, detail, gap } of steps) {
    expect(title).not.toBe('');
    expect(detail).not.toBe('');
    expect(gap).toBeGreaterThanOrEqual(0);
  }
  await expectNoHorizontalScroll(page);
  await learn.press('Enter');
  await expect(page).toHaveURL(/\/learn\/?$/);
  await page.goBack();
  await requests.click();
  await expect(page).toHaveURL(/\/me\/requests\/new/);
});

test('На мобильной главной отступы держат иерархию, каталог открывает круглая стрелка', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const header = page.locator('.trh-public-nav > header');
    const heading = page.locator('#hero-title');
    const search = page.locator('form.sky-search');
    const burger = header.getByRole('button', { name: 'Открыть меню' });
    const section = page.getByRole('region', { name: 'Репетиторы', exact: true });
    const arrow = section.getByRole('link', { name: 'Все анкеты', exact: true });
    await expect(arrow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(arrow).toHaveCSS('border-top-style', 'solid');
    await expect(arrow).toHaveCSS('border-top-width', '1px');
    await expect(burger).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.28)');
    await expect(burger).toHaveCSS('box-shadow', 'none');
    await expect(arrow.locator('span')).toBeHidden();
    await expect(arrow.locator('svg')).toBeVisible();
    await expect(arrow).toHaveCSS('width', '44px');
    await expect(arrow).toHaveCSS('height', '44px');
    const [bar, title, field] = await Promise.all([header.boundingBox(),heading.boundingBox(),search.boundingBox()]);
    expect(title!.y - bar!.y - bar!.height).toBeGreaterThanOrEqual(32);
    expect(field!.y - title!.y - title!.height).toBeGreaterThanOrEqual(32);
    await expectNoHorizontalScroll(page);
    await arrow.click();
    await expect(page).toHaveURL(/\/teachers\/?$/);
  }
});

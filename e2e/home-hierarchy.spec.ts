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
  await expect(showcase.getByRole('link', { name: 'Все анкеты' })).toHaveAttribute('href', '/teachers');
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

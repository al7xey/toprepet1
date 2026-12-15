import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Главная: поиск, три самостоятельных действия и витрина', async ({ page }) => {
  await page.goto('/');
  const hero = page.getByRole('region', { name: /Найдите своего/ });
  const actions = hero.getByRole('navigation', { name: 'Помощь с учёбой' });
  const links = actions.getByRole('link');
  await expect(links).toHaveCount(3);
  const routes = [
    { label: 'Создать заявку', href: '/me/requests/new' },
    { label: 'Спросить ИИ', href: '/assistant' },
    { label: 'Разборы заданий', href: '/learn' },
  ];
  for (const [i, { label, href }] of routes.entries()) {
    await expect(links.nth(i)).toHaveAccessibleName(new RegExp('^' + label));
    await expect(links.nth(i)).toHaveAttribute('href', href);
  }

  const search = hero.getByRole('search');
  await expect(search.getByRole('button', { name: 'Найти репетитора' })).toBeVisible();
  const showcase = page.getByRole('region', { name: 'Репетиторы', exact: true });
  const all = showcase.getByRole('link', { name: 'Все анкеты', exact: true });
  await expect(all).toHaveAttribute('href', '/teachers');
  const heroBox = (await hero.boundingBox())!;
  expect((await showcase.boundingBox())!.y).toBeGreaterThanOrEqual(heroBox.y + heroBox.height);
  await expectNoHorizontalScroll(page);

  await links.nth(2).press('Enter');
  await expect(page).toHaveURL(/\/learn\/?$/);
  await page.goBack();
  await links.first().press('Enter');
  await expect(page).toHaveURL(/\/me\/requests\/new/);
  await page.goBack();
  await all.click();
  await expect(page).toHaveURL(/\/teachers\/?$/);
});

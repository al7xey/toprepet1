import { test, expect } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Использует демо-анкеты');

test('Мои репетиторы: стрелка анкеты и Назад браузера возвращают к выбранному человеку', async ({
  page,
}) => {
  await login(page, 'student');
  await page.goto('/me/account');
  await page.getByRole('link', { name: 'Мои репетиторы', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/tutors\/?$/);
  const url = page.url();
  const compact = (page.viewportSize()?.width ?? 1440) <= 760;
  for (const [index, name] of [
    'Михаил Орлов',
    'Екатерина Морозова',
  ].entries()) {
    const card = page.locator('.trk-card').filter({ hasText: name });
    const open = card.getByRole('link', { name: 'Анкета', exact: true });
    await open.press('Enter');
    const heading = page.getByRole('heading', { name, exact: true });
    await expect(heading).toBeVisible();
    await expectNoHorizontalScroll(page);
    if (index === 0) {
      await page.reload();
      await expect(heading).toBeVisible();
      await page
        .getByRole('button', {
          name: compact ? 'Назад' : 'К моим репетиторам',
          exact: true,
        })
        .press('Enter');
    } else {
      await page.goBack();
    }
    await expect(page).toHaveURL(url);
    await expect(open).toBeVisible();
    await expect(open).toBeFocused();
    await expect(open).toBeInViewport();
    await expectNoHorizontalScroll(page);
    await page.keyboard.press('Shift+Tab');
    await expect(card.getByRole('link', { name: 'Написать' })).toBeFocused();
  }
  if (compact) {
    await expect(
      page.getByRole('link', { name: 'Назад в профиль' }),
    ).toBeVisible();
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/me\/account\/?$/);
});

test('Мои репетиторы: из пустого списка можно открыть каталог и вернуться', async ({
  page,
}) => {
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    state.lessons = [];
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/me/tutors');
  const empty = page.getByText('Репетиторов пока нет', { exact: true });
  await expect(empty).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Найти репетитора' })
    .press('Enter');
  await expect(page.getByRole('searchbox')).toBeEnabled();
  await page.goBack();
  await expect(empty).toBeVisible();
  await expectNoHorizontalScroll(page);
});

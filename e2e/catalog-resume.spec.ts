import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Использует только демо-анкеты');

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
]) {
  test(`TRD-121/124/129: после перезапуска анкеты гость возвращается к нужной карточке, ${width}px`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'Размер окна задаёт сценарий',
    );
    await page.setViewportSize({ width, height });
    await page.goto(
      '/teachers/?subject=История&subject=Математика&subject=Информатика&subject=Химия&priceMax=2000&intro=1',
    );
    const cards = page.locator('a.tc');
    await expect(page.getByRole('searchbox')).toBeEnabled();
    const sort = page.getByRole('button', { name: /^Сортировка:/ });
    await sort.click();
    const dialog = page.getByRole('dialog', { name: 'Сортировка' });
    await dialog.getByRole('tab', { name: 'Дешевле' }).click();
    await dialog.getByRole('button', { name: 'Применить' }).click();
    await expect(sort).toHaveAccessibleName('Сортировка: Сначала дешевле');
    const url = page.url();
    const ids = [
      'sofia-alekseeva',
      'anna-sokolova',
      'mikhail-orlov',
      'dmitry-volkov',
    ];
    const order = () =>
      cards.evaluateAll((list) =>
        list.map((item) => item.getAttribute('data-tutor-id')),
      );
    await expect.poll(order).toEqual(ids);
    await expectNoHorizontalScroll(page);
    const card = cards.nth(2);
    await card.scrollIntoViewIfNeeded();
    await card.focus();
    const scroll = await page.evaluate(() => window.scrollY);
    await card.press('Enter');
    const profile = page.locator('#tutor-name');
    await expect(profile).toHaveText('Михаил Орлов');
    await page.reload();
    await expect(profile).toHaveText('Михаил Орлов');
    expect(new URL(page.url()).searchParams.get('subject')).toBe('Химия');
    await expectNoHorizontalScroll(page);
    if (width <= 760)
      await page.getByRole('button', { name: 'Назад', exact: true }).click();
    else
      await page
        .getByRole('link', { name: 'Все преподаватели', exact: true })
        .click();
    await expect(page).toHaveURL(url);
    await expect.poll(order).toEqual(ids);
    await expect(page.locator('.trh-applied-filter')).toHaveCount(6);
    await expect(sort).toHaveAccessibleName('Сортировка: Сначала дешевле');
    await expect(card).toBeFocused();
    await expect(card).toBeInViewport();
    await expect
      .poll(async () =>
        Math.abs((await page.evaluate(() => window.scrollY)) - scroll),
      )
      .toBeLessThan(3);
    await page.keyboard.press('Tab');
    // The tutor's independent favorite action follows the profile link in tab order.
    await expect(page.getByRole('button', { name: 'Добавить в избранное: Михаил Орлов', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    const next = cards.nth(3);
    await expect(next).toBeFocused();
    await next.press('Enter');
    await expect(profile).toHaveText('Дмитрий Волков');
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(next).toBeFocused();
    await expect(next).toBeInViewport();
    await expectNoHorizontalScroll(page);
  });
}

test('TRD-129: обновление анкеты и возврат за пределом 50 результатов одного запроса', async ({
  page,
}) => {
  // Seed the demo store, then run the entire catalogue flow without an account.
  await login(page, 'student');
  await logout(page);
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const seed = state.tutors[0];
    state.tutors.push(
      ...Array.from({ length: 60 }, (_, i) => ({
        ...seed,
        id: 'guest-test-' + i,
        name: 'Репетитор для проверки ' + i,
      })),
    );
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/teachers/?query=для+проверки');
  await expect(page.locator('.trh-catalog-summary output')).toHaveText(
    /60\sрепетиторов/,
  );
  const cards = page.locator('a.tc');
  for (let loaded = 8; loaded < 56; loaded += 8) {
    await cards.nth(loaded - 1).scrollIntoViewIfNeeded();
  }
  const picked = cards.nth(53);
  await picked.scrollIntoViewIfNeeded();
  await picked.click();
  const heading = page.locator('#tutor-name');
  await expect(heading).toHaveText('Репетитор для проверки 53');
  await page.reload();
  await expect(heading).toHaveText('Репетитор для проверки 53');
  await page.goBack();
  await expect(picked).toBeFocused();
  await expect(picked).toHaveAttribute('data-tutor-id', 'guest-test-53');
  await expect(picked).toBeInViewport();
  await expect(page.getByRole('searchbox')).toHaveValue('для проверки');
});

import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('формы: постоянная ось заголовков, доступный демо-вход и реальные поля вначале', async ({ page }) => {
  for (const route of ['/login', '/signup', '/reset-password']) {
    await page.goto(route);
    const card = page.locator('.trk-auth-card');
    const heading = page.getByRole('heading', { level: 1 });
    await expect(card).toBeVisible();
    await expect.poll(async () => Math.abs((await heading.boundingBox())!.x - (await card.boundingBox())!.x)).toBeLessThan(2);
    expect((await card.locator('.trk-auth-foot a').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (route === '/login') {
      const demo = card.locator('details');
      await expect(demo.getByRole('button', { name: /Репетитор/ })).toBeHidden();
      expect((await page.getByLabel('Почта', { exact: true }).boundingBox())!.y).toBeLessThan((await demo.boundingBox())!.y);
      await demo.locator('summary').focus();
      await page.keyboard.press('Enter');
      await expect(demo.getByRole('button', { name: /Репетитор/ })).toBeVisible();
    }
    await expectNoHorizontalScroll(page);
  }
});

test('чат: одна ссылка на собеседника и графитовое действие только при готовом сообщении', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  const head = page.locator('.tg-head-reports');
  const profile = head.getByRole('link', { name: /Анкета:/ });
  await expect(profile).toBeVisible();
  expect(await head.locator('a[href*="/teachers/"]').count()).toBe(1);
  expect((await profile.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const send = page.getByRole('button', { name: 'Отправить', exact: true });
  await expect(send).toBeDisabled();
  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).fill('Проверяем черновик');
  await expect(send).toBeEnabled();
  await expect(send.locator('.i')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('button', { name: 'Прикрепить фото' }).locator('.i')).not.toHaveCSS('color','rgb(255, 255, 255)');
  await expectNoHorizontalScroll(page);
});

test('запись: сводка рядом только когда хватает места, дата и время остаются различимыми', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/book/anna-sokolova');
  const choices = page.locator('.p-book-choices');
  const review = page.locator('.p-book-review');
  await expect(review).toBeVisible();
  const a = (await choices.boundingBox())!, b = (await review.boundingBox())!;
  const width = (await page.locator('main').boundingBox())!.width;
  if (width >= 820) {
    expect(b.x).toBeGreaterThan(a.x + a.width);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  } else {
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
  }
  const time = choices.locator('.slot:not(:disabled)').first();
  await time.click();
  await expect(time).toHaveClass(/sel/);
  await expect(time).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(review.locator('.trk-rows.boxed')).toHaveCount(0);
  await review.locator('summary').click();
  await expect(review.locator('details > p')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

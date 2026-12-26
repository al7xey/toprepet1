import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('основные разделы выровнены и открываются без стрелки в профиль', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/lessons');
  const title = page.locator('main h1');
  await expect(title).toHaveText('Мои уроки');
  await page.evaluate(() => document.fonts.ready);
  const baseline = (await title.boundingBox())!;
  for (const path of ['/teachers', '/me/requests', '/me/tutors', '/me/chats', '/me/notifications', '/me/account']) {
    await page.goto(path);
    await expect(title).toBeVisible();
    await expect.poll(async () => {
      const next = await title.boundingBox();
      return next ? Math.max(Math.abs(next.x - baseline.x), Math.abs(next.y - baseline.y)) : Infinity;
    }, { message: path }).toBeLessThan(2);
    await expect(page.locator('main .trk-pagehead a.trk-back')).not.toBeVisible();
  }
});

test('мышь перетаскивает вкладки в обе стороны и открывает раздел сайдбара', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop mouse');
  await login(page, 'student');
  await page.goto('/me/lessons');
  const drag = async (from: string, to: string) => {
    const start = (await page.getByRole('tab', { name: from }).boundingBox())!;
    const end = (await page.getByRole('tab', { name: to }).boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByRole('tab', { name: to })).toHaveAttribute('aria-selected', 'true');
  };
  await drag('Предстоящие', 'Прошедшие');
  await drag('Прошедшие', 'Предстоящие');
  const side = page.getByRole('navigation', { name: 'Разделы кабинета' });
  const first = (await side.getByRole('link', { name: 'Занятия', exact: true }).boundingBox())!;
  const last = (await side.getByRole('link', { name: 'Заявки', exact: true }).boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page).toHaveURL(/\/me\/requests\/?$/);
});

test('смена предмета сохраняет день, время и календарь', async ({ page }) => {
  test.skip(true, 'У всех тестовых репетиторов по одному предмету: переключать нечего.');
  await page.goto('/teachers/ekaterina-morozova');
  const calendar = page.locator('.trh-pf-calendar');
  await calendar.getByRole('tab').nth(1).click();
  await calendar.locator('.slot').first().click();
  const selected = await calendar.locator('.slot[aria-pressed=true]').innerText();
  const day = (await calendar.getByRole('tab', { selected: true }).textContent()) ?? '';
  for (const label of ['История', 'Английский']) {
    await page.getByLabel('Предмет', { exact: true }).selectOption({ label });
    await expect(calendar.locator('.trk-slot-skel')).toHaveCount(0);
    await expect(calendar.getByRole('tab', { selected: true })).toHaveText(day);
    await expect(calendar.locator('.slot[aria-pressed=true]')).toHaveText(selected);
  }
});

import { expect, test, type Locator } from '@playwright/test';
import { login } from './helpers';

async function surface(note: Locator) {
  return note.evaluate(element => {
    const css = getComputedStyle(element);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = css.backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = ctx.getImageData(0, 0, 1, 1).data;
    return { red, green, blue, alpha, shadow: css.boxShadow, border: css.borderTopWidth };
  });
}

async function expectCoolGlass(note: Locator) {
  await expect(note).toBeVisible();
  const colors = await surface(note);
  expect(colors.blue, 'информационный фон прохладный, не персиковый').toBeGreaterThan(colors.red);
  expect(colors.alpha).toBeGreaterThan(64);
  expect(colors.alpha).toBeLessThan(235);
  expect(colors.shadow).toBe('none');
  expect(colors.border).toBe('0px');
}

test('нейтральная подсказка мастера заявки использует прохладную полупрозрачную поверхность', async ({ page }) => {
  await page.goto('/me/requests/new');
  for (const name of ['Математика', '5–9 класс', 'Домашние задания']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await expectCoolGlass(page.locator('.trk-note.plain').filter({ hasText: 'Чтобы опубликовать заявку' }));
});

test('инфоподсказка в диалоге не смешивается с зелёным успехом или ошибкой', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Меняется только локальный демо-статус');
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'student');
  await page.goto('/me/lessons/l-1');
  const ok = page.locator('.trk-lesson-state .st').filter({ hasText: 'Подтверждён' });
  await ok.waitFor({state:'visible', timeout:45000});
  const success = await surface(ok);
  expect(success.green).toBeGreaterThan(success.red);
  expect(success.green).toBeGreaterThan(success.blue);
  expect(success.alpha).toBe(255);

  await page.getByRole('main').getByRole('button', { name: 'Отменить урок', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Отменить урок?', exact: true });
  await expectCoolGlass(confirmation.locator('.trk-note').filter({ hasText: 'Если вы уже договорились об оплате' }));
  await confirmation.getByRole('button', { name: 'Не отменять', exact: true }).click();
  await expect(confirmation).toBeHidden();

  // Exercise the existing declined state with the disposable demo fixture, not a real lesson.
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const lesson = state.lessons.find((item: { id: string }) => item.id === 'l-1');
    lesson.status = 'declined';
    lesson.declineReason = 'Синтетическая проверка';
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  const error = page.getByRole('alert').filter({ hasText: 'Репетитор отклонил запись' });
  await expect(error).toBeVisible();
  await expect(error.locator('svg')).toHaveCSS('color', 'rgb(180, 35, 24)');
  expect((await surface(error)).alpha).toBe(255);
});

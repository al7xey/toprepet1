import { expect, test, type Locator } from '@playwright/test';
import { login } from './helpers';

async function surface(note: Locator, channel: 'backgroundColor' | 'color' = 'backgroundColor') {
  return note.evaluate((element, property) => {
    const css = getComputedStyle(element);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = css[property];
    ctx.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = ctx.getImageData(0, 0, 1, 1).data;
    return { red, green, blue, alpha, shadow: css.boxShadow, border: css.borderTopWidth };
  }, channel);
}

async function expectCoolGlass(note: Locator) {
  await expect(note).toBeVisible();
  const colors = await surface(note);
  expect(colors.blue, 'информационный фон прохладный').toBeGreaterThan(colors.red);
  expect(colors.alpha).toBeGreaterThan(64);
  expect(colors.alpha).toBeLessThan(235);
  expect(colors.shadow).toBe('none');
  expect(colors.border).toBe('0px');
}

test('нейтральная подсказка гостевой формы заявки использует прохладную полупрозрачную поверхность', async ({ page }) => {
  await page.goto('/me/requests/new');
  for (const name of ['Математика', '5–9 класс', 'Домашние задания']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await page.getByRole('textbox', { name: 'Описание задачи' }).fill('Разобрать уравнения перед контрольной.');
  await expectCoolGlass(page.locator('.trk-note.plain').filter({
    hasText: 'После входа вы сможете проверить и опубликовать черновик.',
  }));
  // A guest submits this single-page draft to the sign-in flow, not directly to publication.
  await page.getByRole('main').getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/login(?:[/?#]|$)/);
});

test('инфоподсказка в диалоге не смешивается с зелёным успехом или ошибкой', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Меняется только локальный демо-статус');
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'student');
  await page.goto('/me/lessons/l-1');
  const ok = page.locator('.trk-lesson-state .st').filter({ hasText: 'Подтверждён' });
  await ok.waitFor({state:'visible', timeout:45000});
  // Green ink is required in both modes. The normal glass mode omits the panel;
  // engines without that media feature retain the opaque green fallback.
  const success = await surface(ok, 'color');
  await expect(ok.locator('svg')).toBeVisible();
  const panel = await surface(ok);
  const glass = await page.evaluate(() => matchMedia(
    '(prefers-contrast: no-preference) and (forced-colors: none) and (prefers-reduced-transparency: no-preference)',
  ).matches);
  if (glass) {
    expect(panel.alpha).toBe(0);
  } else {
    expect(panel.alpha).toBe(255);
    expect(panel.green).toBeGreaterThan(panel.red);
    expect(panel.green).toBeGreaterThan(panel.blue);
  }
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

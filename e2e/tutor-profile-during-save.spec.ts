import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

// В демо ответ приходит по таймеру. Не даём ему опередить вторую правку или «Назад».
async function duringSave(page: Page, action: () => Promise<void>) {
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  try {
    await next.dblclick();
    await expect(next).toBeDisabled();
    await action();
  } finally {
    await page.clock.resume();
  }
}

test.skip(!!process.env.E2E_API_URL, 'Управляем временем только в демо');

test('анкета: вторая правка описания во время сохранения остаётся на экране', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit');
  const about = page.getByLabel('О себе', { exact: true });
  const first = 'Готовлю к экзаменам. Разбираем задания вместе и тренируемся на примерах.';
  const second = first + ' Выбираем удобный темп.';
  await about.fill(first);
  await duringSave(page, () => about.fill(second));
  await expect(page.getByText('Чтобы сохранить новые правки, нажмите „Дальше“ ещё раз.')).toBeVisible();
  await expect(about).toHaveValue(second);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await expect(page).toHaveURL(/step=2/);
  await page.goto('/tutor/profile/edit');
  await expect(about).toHaveValue(second);
});

for (const step of [3, 4]) {
  test('анкета: «Назад» во время сохранения не отменяется ответом, шаг ' + step, async ({ page }) => {
    await login(page, 'tutor');
    await page.goto('/tutor/profile/edit?step=' + (step - 1));
    const next = page.getByRole('button', { name: 'Дальше', exact: true });
    if (step === 3) {
      await page.getByRole('button', { name: '5–9 класс' }).click();
      await page.getByLabel('Опыт преподавания').selectOption({ label: '3–5 лет' });
    }
    await next.click();
    await expect(page).toHaveURL(new RegExp('step=' + step));
    if (step === 3) await page.getByLabel('Цена за урок, ₽').fill('1777');
    else await page.getByRole('button', { name: 'Добавить время' }).last().click();
    await duringSave(page, async () => {
      await page.goBack();
      await expect(page).toHaveURL(new RegExp('step=' + (step - 1)));
    });
    await expect(next).toBeEnabled();
    await expect(page).toHaveURL(new RegExp('step=' + (step - 1)));
    await expectNoHorizontalScroll(page);
  });
}

test('анкета: новая правка расписания не теряется во время сохранения', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=4');
  const add = page.getByRole('button', { name: 'Добавить время' });
  await add.first().click();
  const intervals = page.locator('.trk-interval');
  const count = await intervals.count();
  await duringSave(page, () => add.last().click());
  await expect(page.getByText('Чтобы сохранить новые правки, нажмите „Дальше“ ещё раз.')).toBeVisible();
  await expect(intervals).toHaveCount(count + 1);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await expect(page).toHaveURL(/step=5/);
  await page.goto('/tutor/profile/edit?step=4');
  await expect(intervals).toHaveCount(count + 1);
});

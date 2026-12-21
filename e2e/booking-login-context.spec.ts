import { expect, test } from '@playwright/test';
import { ACCOUNTS, expectNoHorizontalScroll } from './helpers';

const booking = '/book/ekaterina-morozova';

test('Вход из анкеты объясняет цель и возвращает к прежнему времени', async ({ page, viewport }, info) => {
  await page.goto('/teachers/ekaterina-morozova/');
  const main = page.getByRole('main');
  const schedule = main.getByRole('region', { name: 'Расписание занятий', exact: true });
  const slot = schedule.locator('button.slot:enabled').first();
  await expect(main.getByRole('heading', { name: 'Екатерина Морозова', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(slot).toBeVisible({ timeout: 15_000 });
  const day = await schedule.getByRole('tab', { selected: true }).getAttribute('aria-label');
  const time = (await slot.innerText()).trim();
  if (viewport && viewport.width < 600) {
    await main.getByRole('button', { name: 'Расписание', exact: true }).tap();
    await slot.tap();
  } else {
    await slot.click();
  }
  await expect(main.locator('.trh-pf-chosen')).toContainText(time);
  const goBook = main.getByRole('link', { name: 'Записаться на урок', exact: true });
  const href = await goBook.getAttribute('href');
  expect(href).toMatch(/[?&]start=/);
  if (viewport && viewport.width < 600) await goBook.tap();
  else await goBook.click();

  await expect(main.getByRole('heading', { name: 'Войдите, чтобы записаться', exact: true, level: 1 })).toBeVisible();
  await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === href);
  const submit = main.getByRole('button', { name: 'Войти', exact: true });
  await expect(submit).toBeInViewport();
  await expectNoHorizontalScroll(page);
  if (process.env.BOOKING_LOGIN_PROOF_DIR) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: `${process.env.BOOKING_LOGIN_PROOF_DIR}/${info.project.name}-login.png`, animations: 'disabled'});
  }
  await main.locator('input[type=email]').fill(ACCOUNTS.student);
  await main.locator('input[type=password]').fill('demo');
  await submit.click();
  await expect(page).toHaveURL(url => url.pathname + url.search === href);
  const summary = main.locator('.trk-summary');
  await expect(summary).toContainText(`${day}, ${time}`);
  const editTime = main.getByRole('button', { name: 'Изменить время', exact: true });
  await expect(editTime).toBeVisible();
  await editTime.click();
  await expect(main.getByRole('region', { name: 'Когда' }).getByRole('tab', { selected: true })).toHaveAttribute('aria-label', day!);
});

test('Обычный вход, неподходящие адреса и возврат после смены пароля сохраняют заголовок', async ({ page }) => {
  const title = page.getByRole('main').getByRole('heading', { level: 1, name: 'Вход', exact: true });
  for (const next of [undefined, booking + '/done', 'https://example.invalid/book/ekaterina-morozova']) {
    await page.goto(next ? '/login?' + new URLSearchParams({ next }) : '/login');
    await expect(title).toBeVisible();
  }
  await page.addInitScript(() => {
    // UI fixture only: these are the history flags that a completed reset sets.
    if (location.pathname === '/login') history.replaceState({ ...history.state, usr: { passwordResetCompleted: true } }, '');
  });
  await page.goto('/login?' + new URLSearchParams({ next: booking }));
  await expect(title).toBeVisible();
  await expect(page.getByText('Пароль изменён. Войдите с новым паролем', { exact: true })).toBeVisible();
});

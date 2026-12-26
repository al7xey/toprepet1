import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('выбор предметов использует стекло и один видимый контур', async ({ page, baseURL }, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только локальная демоверсия');
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
  await page.goto('/signup');
  await page.getByLabel('Имя', { exact: true }).fill('Проверка стекла');
  await page.getByLabel('Почта', { exact: true }).fill('glass-check@example.invalid');
  await page.getByLabel('Пароль', { exact: true }).fill('Test-only-local-42!');
  await page.getByLabel('Повторите пароль', { exact: true }).fill('Test-only-local-42!');
  await page.getByText('Принимаю правила регистрации', { exact: true }).click();
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/account/); // onboarding is an optional, separate route
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/onboarding/);
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  const group = page.locator('.trk-option-chips');
  const selected = group.getByRole('button', { name: 'Программирование', exact: true });
  const neighbor = group.getByRole('button', { name: 'Математика', exact: true });
  if (info.project.name === 'phone') await selected.tap(); else await selected.click();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await expect(neighbor).toHaveAttribute('aria-pressed', 'false');
  if (process.env.TOPREPET_GLASS_PROOF) {
    await page.evaluate(() => document.fonts.ready);
    await selected.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.screenshot({ path: `${process.env.TOPREPET_GLASS_PROOF}-${info.project.name}.png`, animations: 'disabled' });
  }
  for (const chip of [selected, neighbor]) {
    const paint = await chip.evaluate(el => {
      const css = getComputedStyle(el);
      return { fill: css.backgroundColor, glass: css.backgroundImage, radius: css.borderTopLeftRadius };
    });
    expect(paint.fill).toBe('rgba(0, 0, 0, 0)');
    expect(paint.glass).toMatch(/linear-gradient.*rgba\(/);
    expect(paint.radius).toBe('999px');
  }
  await selected.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(selected).toBeFocused();
  await expect(selected).toHaveCSS('outline-style', 'solid');
  await expect(selected).toHaveCSS('box-shadow', 'none');
  await expectNoHorizontalScroll(page);
});

import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

// Only solid, opaque sRGB foreground/background pairs: a transparent button
// needs a separate measurement, not an assumed white or black backdrop.
function luminance(color: string) {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
  if (!match) throw new Error('Ожидался сплошной цвет: ' + color);
  const [r, g, b] = match.slice(1).map((value) => {
    const channel = Number(value) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

async function checkAction(page: Page, name: string, click = true) {
  const button = page.getByRole('button', { name, exact: true });
  await expect(button).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const { foreground, background, size, weight, fits } = await button.evaluate((el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      foreground: style.color,
      background: style.backgroundColor,
      size: parseFloat(style.fontSize),
      weight: Number(style.fontWeight),
      fits: el.scrollWidth <= el.clientWidth && rect.left >= 0 && rect.right <= innerWidth,
    };
  });
  const a = luminance(foreground);
  const b = luminance(background);
  const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  // WCAG AA: 18pt regular or 14pt bold is large text. Compare without rounding.
  const large = size >= 24 || (weight >= 700 && size >= 14 * 96 / 72);
  expect.soft(contrast, name + ': ' + size + 'px/' + weight + ', ' + foreground + ' на ' + background)
    .toBeGreaterThanOrEqual(large ? 3 : 4.5);
  await expect(button).toHaveCSS('height', '48px');
  expect(fits, name + ': кнопка и текст помещаются').toBe(true);
  await expectNoHorizontalScroll(page);
  if (click) await button.click();
}

test('читаемые кнопки: анкета → вход → регистрация → онбординг', async ({ page }) => {
  await page.goto('/teachers/anna-sokolova/');
  await checkAction(page, 'Написать');
  await checkAction(page, 'Войти', false);
  await page.getByRole('link', { name: 'Зарегистрироваться', exact: true }).click();
  await page.getByLabel('Имя', { exact: true }).fill('Проверка кнопок');
  await page.getByLabel('Почта', { exact: true }).fill('cta@example.invalid');
  await page.getByLabel('Пароль', { exact: true }).fill('Strong-local-test-42!');
  await page.getByLabel('Повторите пароль', { exact: true }).fill('Strong-local-test-42!');
  await page.getByText(/Принимаю/).click();
  await checkAction(page, 'Создать аккаунт');
  await checkAction(page, 'Дальше');
  await expect(page.getByRole('heading', { name: 'Какие предметы нужны?' })).toBeVisible();
  await checkAction(page, 'Дальше');
  await checkAction(page, 'Готово');
  await expect(page.getByLabel('Сообщение', { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

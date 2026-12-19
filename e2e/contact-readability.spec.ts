import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

function luminance(r: number, g: number, b: number) {
  function linear(value: number) {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

async function checkAction(page: Page, name: string, click = true) {
  const button = page.getByRole('main').getByRole('button', { name, exact: true });
  await expect(button).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const { foreground, size, weight, fits, height, inkAreas } = await button.evaluate((el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const inkAreas: Array<{ left: number; top: number; right: number; bottom: number }> = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const part of range.getClientRects()) {
        inkAreas.push({
          left: Math.ceil(part.left - rect.left),
          top: Math.ceil(part.top - rect.top),
          right: Math.floor(part.right - rect.left),
          bottom: Math.floor(part.bottom - rect.top),
        });
      }
    }
    return {
      foreground: style.color,
      size: parseFloat(style.fontSize),
      weight: Number(style.fontWeight),
      height: rect.height,
      inkAreas,
      fits: el.scrollWidth <= el.clientWidth && rect.left >= 0 && rect.right <= innerWidth,
    };
  });

  // Normal/disabled styles can use a gradient or translucent glass, not a
  // solid background-color. Sample the painted backdrop under the whole label,
  // removing only its glyphs while preserving dimensions and background paint.
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(foreground);
  expect(rgb, name + ': цвет текста должен быть непрозрачным').not.toBeNull();
  const a = luminance(Number(rgb![1]), Number(rgb![2]), Number(rgb![3]));
  expect(inkAreas, name + ': текст кнопки отрисован').not.toHaveLength(0);
  const background = await button.screenshot({
    scale: 'css',
    animations: 'disabled',
    style: 'button { -webkit-text-fill-color: transparent !important; }',
  });
  const rgbPixels = await page.evaluate(async ({ image, areas }) => {
    const bitmap = new Image();
    bitmap.src = 'data:image/png;base64,' + image;
    await bitmap.decode();
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.naturalWidth;
    canvas.height = bitmap.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    return areas.flatMap(({ left, top, right, bottom }) => Array.from(
      context.getImageData(left, top, right - left, bottom - top).data,
    ));
  }, { image: background.toString('base64'), areas: inkAreas });
  expect(rgbPixels.length, name + ': пиксели фона измерены').toBeGreaterThan(0);
  let minContrast = Infinity;
  for (let i = 0; i < rgbPixels.length; i += 4) {
    const b = luminance(rgbPixels[i], rgbPixels[i + 1], rgbPixels[i + 2]);
    minContrast = Math.min(minContrast, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
  }
  // WCAG AA: 18pt regular or 14pt bold is large text. Compare without rounding.
  const large = size >= 24 || (weight >= 700 && size >= 14 * 96 / 72);
  expect.soft(minContrast, name + ': ' + size + 'px/' + weight + ', ' + foreground)
    .toBeGreaterThanOrEqual(large ? 3 : 4.5);
  expect(height, name + ': высота кнопки').toBeGreaterThanOrEqual(name === 'Написать' ? 44 : 48);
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

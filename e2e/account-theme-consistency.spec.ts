import { expect, test } from '@playwright/test';
import { login, expectNoHorizontalScroll, desktopScale } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('онбординг: компактный переключатель, видимый выбор и чистый каталог', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Имя', { exact: true }).fill('Проверка интерфейса');
  await page.getByLabel('Почта', { exact: true }).fill('ui-' + Date.now() + '@example.invalid');
  await page.getByLabel('Пароль', { exact: true }).fill('Test-only-local-42!');
  await page.getByLabel('Повторите пароль', { exact: true }).fill('Test-only-local-42!');
  await page.getByText('Принимаю правила регистрации', { exact: true }).click();
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page).toHaveURL(/onboarding/);
  const own = page.getByRole('tab', { name: 'Для себя', exact: true });
  await expect(own).toHaveAttribute("tabindex", "0");
  await own.click();
  await expect(own).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.trk-onboarding-form .trk-seg-pill')).toBeVisible();
  const progress = await page.locator('.trk-progress .prog').boundingBox();
  expect(Math.abs(progress!.height - 6 * await desktopScale(page))).toBeLessThan(0.1);
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  const subject = page.getByRole('button', { name: 'Программирование', exact: true });
  await subject.click();
  await expect(subject).toHaveAttribute('aria-pressed', 'true');
  await expect(subject).toHaveCSS('outline-color', 'rgb(98, 108, 136)');
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
  await expect(page).toHaveURL(/\/teachers\/?$/);
  await expect(page.getByRole('button', { name: 'Убрать фильтр: Программирование' })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('кабинет: вертикальный индикатор, тестирование и компактный каталог', async ({ page, isMobile }) => {
  await login(page, 'student');
  await page.goto('/teachers');
  if (!isMobile) {
    const nav = page.getByRole('navigation', { name: 'Разделы кабинета', exact: true });
    const lessons = nav.getByRole('link', { name: 'Занятия', exact: true });
    const start = await nav.locator('.trk-side-pill').evaluate(e => e.getBoundingClientRect().y);
    await lessons.hover();
    await expect.poll(() => nav.locator('.trk-side-pill').evaluate(e => e.getBoundingClientRect().y)).toBeGreaterThan(start);
    await nav.getByRole('link', { name: 'Тестирование', exact: true }).click();
    await expect(page).toHaveURL(/\/learn\/?$/);
    await page.goto('/teachers?query=НесуществующийПредмет444');
    await expect(page.locator('.trk-pagehead h1')).toHaveCSS('font-size', '28px');
    const scale = await desktopScale(page);
    const search=page.locator('.catalog-search-main');
    const aperture=await search.evaluate(e=>{
      const css=getComputedStyle(e);
      return {height:e.getBoundingClientRect().height,edges:parseFloat(css.borderTopWidth)+parseFloat(css.borderBottomWidth)};
    });
    // The matte search adds one real border around the original 64px control.
    // Preserve the inner control height rather than counting its edge as content.
    expect(aperture.edges).toBeGreaterThan(1.5);
    expect(aperture.height-aperture.edges*scale).toBeCloseTo(64 * scale, 1);
    const empty = page.locator('.trk-empty').filter({ hasText: 'Репетиторы не найдены' });
    await expect(empty).toBeVisible();
    expect((await empty.boundingBox())!.width).toBeLessThanOrEqual(540 * scale + 0.1);
  }
  if (isMobile) {
    await page.getByRole('navigation', { name: 'Разделы', exact: true }).getByRole('link', { name: 'Профиль', exact: true }).click();
    await page.getByRole('main').getByRole('link', { name: 'Тестирование', exact: true }).click();
    await expect(page).toHaveURL(/\/learn\/?$/);
  }
  await expectNoHorizontalScroll(page);
});

test('чат: ввод не скрывает отправку, скрепка и стрелка выровнены', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats');
  await page.locator('.tg-row:not(.as-row)').filter({ hasNotText: 'ИИ-помощник' }).first().click();
  const input = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  const send = page.getByRole('button', { name: 'Отправить', exact: true });
  await input.fill('Проверка видимой кнопки отправки');
  await expect(send).toBeInViewport();
  await expect(send).toBeEnabled();
  const arrow = send.locator('[data-icon="send"]');
  await expect(arrow).toBeVisible();
  const paint = await arrow.evaluate((element) => {
    const icon = getComputedStyle(element);
    const button = getComputedStyle(element.closest('button')!);
    const stops = button.backgroundImage === 'none'
      ? [button.backgroundColor]
      : button.backgroundImage.match(/rgba?\([^)]+\)/g) ?? [];
    const luminance = (color: string) => {
      const match = /^rgba?\((\d+), (\d+), (\d+)(?:, 1)?\)$/.exec(color);
      if (!match) throw new Error('Expected an opaque sRGB paint: ' + color);
      return match.slice(1).map(Number).map((channel) => {
        const v = channel / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, v, index) => sum + v * [0.2126, 0.7152, 0.0722][index], 0);
    };
    const stroke = luminance(icon.stroke);
    return {
      opacity: Number(icon.opacity) * Number(icon.strokeOpacity) * Number(button.opacity),
      contrasts: stops.map((stop) => {
        const background = luminance(stop);
        return (Math.max(stroke, background) + 0.05) / (Math.min(stroke, background) + 0.05);
      }),
    };
  });
  // Meaningful icon against the least contrasting opaque stop (WCAG 2.2, 1.4.11).
  expect(paint.opacity).toBe(1);
  expect(paint.contrasts.length).toBeGreaterThan(0);
  expect(Math.min(...paint.contrasts)).toBeGreaterThanOrEqual(3);
  await expect(input).toBeFocused();
  const frame = page.locator('.tr-chat-entry').filter({ has: input });
  // Outline widths snap to physical pixels under CSS zoom.
  const scale = await desktopScale(page);
  expect(Math.abs(await frame.evaluate(e => parseFloat(getComputedStyle(e).outlineWidth)) * scale - 2 * scale)).toBeLessThan(0.5);
  await expect(frame).toHaveCSS('outline-style', 'solid');
  // The keyboard ring replaces the quiet edge instead of stacking outside it.
  expect(Math.abs(await frame.evaluate(e => parseFloat(getComputedStyle(e).outlineOffset)) + 2)).toBeLessThan(0.1);
  await expect(frame).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await expect(frame).toHaveCSS('box-shadow', 'none');
  await expect(input).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const attach = await page.getByRole('button', { name: 'Прикрепить фото', exact: true }).boundingBox();
  const submit = await send.boundingBox();
  expect(submit!.width).toBeGreaterThanOrEqual(44);
  expect(submit!.width).toBe(submit!.height);
  expect(Math.abs(attach!.y + attach!.height / 2 - submit!.y - submit!.height / 2)).toBeLessThan(1);
  await send.click();
  await expect(input).toHaveValue('');
  await expect(page.locator('.tg-thread').getByText('Проверка видимой кнопки отправки', { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('у выбранного предмета фокус заметен одним контуром и не меняет скругление', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Имя', { exact: true }).fill('Проверка контура');
  await page.getByLabel('Почта', { exact: true }).fill('focus-' + Date.now() + '@example.invalid');
  await page.getByLabel('Пароль', { exact: true }).fill('Test-only-local-42!');
  await page.getByLabel('Повторите пароль', { exact: true }).fill('Test-only-local-42!');
  await page.getByText('Принимаю правила регистрации', { exact: true }).click();
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page).toHaveURL(/onboarding/);
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  const subject = page.getByRole('button', { name: 'Программирование', exact: true });
  await subject.click();
  await expect(subject).toHaveAttribute('aria-pressed', 'true');
  await expect(subject).toHaveCSS('border-radius', '999px');
  await expect(subject).toHaveCSS('box-shadow', 'none');
  expect(Math.abs(await subject.evaluate(e => parseFloat(getComputedStyle(e).outlineOffset)) + 2)).toBeLessThan(0.2);
  const selectedColor = await subject.evaluate(element => getComputedStyle(element).outlineColor);
  await subject.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(subject).toBeFocused();
  await expect(subject).toHaveAttribute('aria-pressed', 'true');
  await expect(subject).toHaveCSS('border-radius', '999px');
  await expect(subject).toHaveCSS('outline-style', 'solid');
  await expect(subject).not.toHaveCSS('outline-color', selectedColor);
  expect(Math.abs(await subject.evaluate(e => parseFloat(getComputedStyle(e).outlineOffset)) + 3)).toBeLessThan(0.2);
  await expect(subject).toHaveCSS('box-shadow', 'none');
});

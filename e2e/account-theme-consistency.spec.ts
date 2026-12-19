import { expect, test } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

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
  expect(await page.locator('.trk-progress .prog').evaluate(e => e.getBoundingClientRect().height)).toBe(6);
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

test('кабинет: вертикальная линза, разборы и компактный каталог', async ({ page, isMobile }) => {
  await login(page, 'student');
  await page.goto('/teachers');
  if (!isMobile) {
    const nav = page.getByRole('navigation', { name: 'Разделы кабинета', exact: true });
    const lessons = nav.getByRole('link', { name: 'Мои уроки', exact: true });
    const start = await nav.locator('.trk-side-pill').evaluate(e => e.getBoundingClientRect().y);
    await lessons.hover();
    await expect.poll(() => nav.locator('.trk-side-pill').evaluate(e => e.getBoundingClientRect().y)).toBeGreaterThan(start);
    await nav.getByRole('link', { name: 'Разборы заданий', exact: true }).click();
    await expect(page).toHaveURL(/\/learn\/?$/);
    await page.goto('/teachers?query=НесуществующийПредмет444');
    await expect(page.locator('.trk-pagehead h1')).toHaveCSS('font-size', '28px');
    expect((await page.locator('.catalog-search-main').boundingBox())!.height).toBeLessThanOrEqual(56);
    const empty = page.locator('.trk-empty').filter({ hasText: 'Репетиторы не найдены' });
    await expect(empty).toBeVisible();
    expect((await empty.boundingBox())!.width).toBeLessThanOrEqual(540);
  }
  if (isMobile) {
    await page.getByRole('navigation', { name: 'Разделы', exact: true }).getByRole('link', { name: 'Разборы', exact: true }).click();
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
  await expect(send).toBeVisible();
  await expect(send).toBeEnabled();
  await expect(send.locator('.i')).toHaveCSS('stroke', 'rgb(36, 36, 40)');
  await expect(input).toBeFocused();
  await expect(input).toHaveCSS('outline-width', '2px');
  await expect(input).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const attach = await page.getByRole('button', { name: 'Прикрепить фото', exact: true }).boundingBox();
  const submit = await send.boundingBox();
  expect(Math.abs(attach!.y + attach!.height / 2 - submit!.y - submit!.height / 2)).toBeLessThan(1);
  await send.click();
  await expect(input).toHaveValue('');
  await expect(page.locator('.tg-thread').getByText('Проверка видимой кнопки отправки', { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('у выбранного предмета клавиатурный фокус образует отдельный внешний контур', async ({ page }) => {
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
  await expect(subject).toHaveCSS('outline-offset', '-2px');
  await subject.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(subject).toBeFocused();
  await expect(subject).toHaveCSS('outline-offset', '2px');
  await expect(subject).toHaveCSS('box-shadow', /98, 108, 136/);
});

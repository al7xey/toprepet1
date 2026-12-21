import { expect, test } from '@playwright/test';
import { login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Роль при регистрации отмечена видимой линзой после выбора клавиатурой', async ({ page }) => {
  await page.goto('/signup');
  const group = page.locator('.p-auth-role-switch');
  await group.getByRole('tab').first().press('ArrowRight');
  const tutor = group.getByRole('tab', { name: 'Хочу преподавать' });
  await expect(tutor).toBeFocused();
  await expect(tutor).toHaveAttribute('aria-selected', 'true');
  const lens = group.locator('.trk-seg-pill');
  await expect(lens).not.toHaveCSS('box-shadow', 'none');
  await expect.poll(async () => {
    const [pill, tab] = await Promise.all([lens.boundingBox(), tutor.boundingBox()]);
    return pill && tab ? Math.abs(pill.x - tab.x) + Math.abs(pill.width - tab.width) : Infinity;
  }).toBeLessThan(2);
  await page.emulateMedia({ contrast: 'more' });
  await page.keyboard.press('Tab');
  await expect(lens).toBeHidden();
  await expect(tutor).toHaveCSS('outline-style', 'solid');
});

test('Лупа каталога отправляет введённый запрос без экранной клавиатуры', async ({ page }) => {
  await page.goto('/teachers/');
  const search = page.locator('.trh-catalog-search');
  await search.getByRole('searchbox').fill('  Анна ');
  const submit = search.getByRole('button', { name: 'Найти репетитора', exact: true });
  await expect(submit).toBeVisible();
  const box = (await submit.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await submit.click();
  await expect.poll(() => new URL(page.url()).searchParams.get('query')).toBe('Анна');
  await expect(page.locator('.tutor-card').first()).toContainText('Анна Соколова');
});

test('Кнопки фильтров и сортировки остаются круглыми на планшете и компьютере', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/teachers/');
  await expect(page.getByRole('searchbox')).toBeEnabled();
  const buttons = page.locator('.trh-tools .chipf.ico');
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    await expect(button).toBeVisible();
    const box = (await button.boundingBox())!;
    expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  await buttons.last().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(buttons.last()).toBeFocused();
});

test('В профиле иконки разделов отступают от обоих краёв панели', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 667, height: 360 });
  await login(page, isMobile ? 'student' : 'tutor');
  await page.goto(isMobile ? '/me/account' : '/tutor/account');
  const panel = page.getByRole('navigation', { name: 'Разделы кабинета' });
  await expect(panel).toBeVisible();
  const insets = await panel.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return [...el.querySelectorAll('.trk-navrow .i')].map(icon => {
      const r = icon.getBoundingClientRect();
      return Math.min(r.left - bounds.left, bounds.right - r.right);
    });
  });
  expect(insets.length).toBeGreaterThan(0);
  expect(Math.min(...insets)).toBeGreaterThanOrEqual(12);
});

test('Поля отзыва и обращения вмещают несколько строк и сохраняют скругление при фокусе', async ({ page }) => {
  await login(page, 'student');
  for (const path of ['/me/lessons/l-4/review', '/me/lessons/l-7/problem']) {
    await page.goto(path);
    const field = page.locator('.trk-input-box.area textarea');
    await expect(field).toBeVisible();
    const geometry = () => field.evaluate(el => {
      const parent = el.parentElement!;
      return {
        radius: getComputedStyle(parent).borderTopLeftRadius,
        rows: Math.floor((el.clientHeight + 1) / parseFloat(getComputedStyle(el).lineHeight)),
        height: parent.offsetHeight,
      };
    });
    const initial = await geometry();
    expect(initial.height).toBeGreaterThanOrEqual(120);
    expect(initial.rows).toBeGreaterThanOrEqual(4);
    expect(initial.radius).toBe('28px');
    await field.fill('Первая строка\nВторая строка\nТретья строка\nЧетвёртая строка');
    await expect(field).toBeFocused();
    expect(await geometry()).toEqual(initial);
    expect(await field.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  }
});

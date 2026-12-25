import { expect, test } from '@playwright/test';
import { login } from './helpers';
import {lightGlass} from './glass-material-assert';

test('регистрация: у поля один контур в покое, при фокусе и ошибке', async ({ page }) => {
  await page.goto('/signup');
  const name = page.getByLabel('Имя', { exact: true });
  const password = page.getByLabel('Пароль', { exact: true });
  const repeated = page.getByLabel('Повторите пароль', { exact: true });
  const read = (input: typeof name) => input.evaluate(element => {
    const wrap = element.closest('.trk-input-box')!;
    const skin = getComputedStyle(wrap), rim = getComputedStyle(wrap, '::after');
    return {
      radius: skin.borderTopLeftRadius,
      outline: skin.outlineStyle,
      shadow: skin.boxShadow,
      stroke: skin.getPropertyValue('--field-rim-width').trim(),
      color: skin.getPropertyValue('--field-rim-ink').trim(),
      ring: rim.boxShadow,
    };
  });
  const idle = await read(name);
  await lightGlass(name.locator('xpath=ancestor::div[contains(@class,"trk-input-box")]'));
  expect(idle.stroke).toBe('1px');
  await name.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(name).toBeFocused();
  const focus = await read(name);
  expect(focus).toMatchObject({ radius: '999px', outline: 'none', shadow: 'none', stroke: '2px' });
  expect(focus.color).not.toBe(idle.color);
  expect((focus.ring.match(/inset/g) ?? []).length).toBe(1);

  await name.fill('Проверка оформления');
  await page.getByLabel('Почта', { exact: true }).fill('qa-field-edge@example.invalid');
  await password.fill('12345678901234567');
  await repeated.fill('12345678901234567');
  await page.getByText('Принимаю правила регистрации', { exact: true }).click();
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await expect(password).toBeFocused();
  await expect(password).toHaveAccessibleDescription('Пароль не может состоять только из цифр.');
  const error = await read(password);
  expect(error.outline).toBe('none');
  expect(error.shadow).toBe('none');
  expect((error.ring.match(/inset/g) ?? []).length).toBe(1);
  expect(error.color).not.toBe(focus.color);
});

test('настройки: выпадающий часовой пояс не дублирует контур своего поля', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/account/settings');
  await page.getByRole('button', { name: 'Личные данные', exact: true }).click();
  const select = page.getByLabel('Часовой пояс', { exact: true });
  await lightGlass(select.locator('xpath=ancestor::div[contains(@class,"trk-input-box")]'));
  await select.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(select).toBeFocused();
  await expect(select).toHaveCSS('outline-style', 'none');
  await expect(select).toHaveCSS('box-shadow', 'none');
  const surround = await select.evaluate(element => {
    const parent = element.closest('.trk-input-box')!;
    return { focused: element.matches(':focus-visible'), width: getComputedStyle(parent).getPropertyValue('--field-rim-width').trim(), shadow: getComputedStyle(parent, '::after').boxShadow };
  });
  expect(surround.focused).toBe(true);
  expect(surround.width).toBe('2px');
  expect((surround.shadow.match(/inset/g) ?? []).length).toBe(1);
});

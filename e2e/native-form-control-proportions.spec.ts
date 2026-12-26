import { expect, test } from '@playwright/test';

test('маскированное и видимое поле пароля имеют общие пропорции с почтой', async ({ page }) => {
  await page.goto('/signup');
  const email = page.getByLabel('Почта', { exact: true });
  const password = page.getByLabel('Пароль', { exact: true });
  const metrics = () => password.evaluate(input => {
    const s = getComputedStyle(input);
    return [s.fontFamily, s.fontSize, s.fontWeight, input.parentElement!.offsetHeight];
  });
  const reference = await email.evaluate(input => {
    const s = getComputedStyle(input);
    return [s.fontFamily, s.fontSize, s.fontWeight, input.parentElement!.offsetHeight];
  });
  expect(await metrics()).toEqual(reference);
  await page.getByRole('button', { name: 'Показать пароль' }).first().click();
  await expect(password).toHaveAttribute('type', 'text');
  expect(await metrics()).toEqual(reference);
  await page.getByRole('button', { name: 'Скрыть пароль' }).first().click();
  await expect(password).toHaveAttribute('type', 'password');
  expect(await metrics()).toEqual(reference);
});

test('нативный список занимает всю видимую пилюлю', async ({ page }) => {
  await page.goto('/learn');
  const select = page.getByRole('combobox', { name: 'Предмет' });
  const geometry = await select.evaluate(node => {
    const e = node as HTMLSelectElement;
    const pill = e.parentElement!;
    return { h: e.offsetHeight, w: e.offsetWidth, pillH: pill.clientHeight, pillW: pill.clientWidth };
  });
  expect(geometry.h).toBeGreaterThanOrEqual(geometry.pillH - 1);
  expect(geometry.w).toBeGreaterThanOrEqual(geometry.pillW - 1);
  await select.selectOption('Математика');
  await expect(select).toHaveValue('Математика');
});

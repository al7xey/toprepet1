import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('многострочное поле материала использует общий большой радиус и не прячет действие в коротком окне', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone' || Boolean(process.env.E2E_API_URL), 'Изолированный сенсорный прогон');
  await page.setViewportSize({ width: 320, height: 480 });
  await login(page, 'tutor');
  await page.locator('.trk-tabbar a[href$="/tutor/account"]').tap();
  const students = page.locator('main a[href$="/tutor/students"]').first();
  // On the smallest screen the account shortcut is farther down the page.
  await students.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await students.tap();
  await page.getByRole('link', { name: 'Материалы', exact: true }).tap();
  await expect(page).toHaveURL(/\/tutor\/materials/);

  await page.getByRole('textbox', { name: 'Название', exact: true }).fill('Тестовое оформление материала');
  const body = page.getByRole('textbox', { name: 'Текст материала', exact: true });
  await body.fill('Пример решения.\nВторая строка учебного текста.');
  const field = body.locator('..');
  const geometry = await field.evaluate(node => {
    const styles = getComputedStyle(node);
    return { radius: styles.borderTopLeftRadius, token: styles.getPropertyValue('--r-card-compact').trim() };
  });
  expect(geometry.radius).toBe(geometry.token);
  expect(Number.parseFloat(geometry.radius)).toBeGreaterThanOrEqual(24);
  await expect(body).toBeFocused();
  const focusEdge = await field.evaluate(node => ({ width: getComputedStyle(node).getPropertyValue('--field-rim-width').trim(), edge: getComputedStyle(node, '::after').boxShadow }));
  expect(focusEdge.width).toBe('2px');
  expect((focusEdge.edge.match(/inset/g) ?? []).length).toBe(1);
  await page.keyboard.press('Tab');
  const submit = page.getByRole('button', { name: 'Добавить в анкету', exact: true });
  await expect(submit).toBeFocused();
  await expect.poll(() => submit.evaluate(element => {
    const { left, width, top, bottom } = element.getBoundingClientRect();
    const x = left + width / 2;
    return [top + 2, bottom - 2].every(y => element.contains(document.elementFromPoint(x, y)));
  })).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Тестовое оформление материала', exact: true })).toBeVisible();
});

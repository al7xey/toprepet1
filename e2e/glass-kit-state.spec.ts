import { expect, test } from '@playwright/test';
import { desktopScale, expectNoHorizontalScroll, login } from './helpers';

for (const width of [320, 1440]) {
  test('Тумблер остаётся стеклянным и переключается клавишей на ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await login(page, 'tutor');
    await page.goto('/tutor/profile/edit?step=3');
    const toggle = page.getByRole('switch', { name: /Бесплатное знакомство/ });
    await expect(toggle).toBeEnabled();
    const track = toggle.locator('+ .switch');
    const checked = await toggle.isChecked();
    const old = await track.evaluate((el) => getComputedStyle(el, '::after').transform);
    await toggle.focus();
    await expect(toggle).toBeFocused();
    await toggle.press('Space');
    if (checked) await expect(toggle).not.toBeChecked();
    else await expect(toggle).toBeChecked();
    await expect.poll(() => track.evaluate((el) => getComputedStyle(el, '::after').transform)).not.toBe(old);
    await expect(track).toHaveCSS('background-image', /linear-gradient.*rgba/);
    await expect(track).not.toHaveCSS('backdrop-filter','none');
    expect(await track.evaluate((el) => getComputedStyle(el, '::after').backgroundImage)).toMatch(/linear-gradient.*rgba/);
    expect(Math.abs((await track.boundingBox())!.width - 52 * await desktopScale(page))).toBeLessThan(0.1);
    await expectNoHorizontalScroll(page);
  });
}

test('Список настроек читает подсказку и не перекрывает длинный выбранный часовой пояс', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 'student');
  await page.goto('/me/account/settings?section=data');
  const select = page.getByRole('combobox', { name: 'Часовой пояс' });
  await expect(select).toHaveAccessibleDescription('Время уроков указано по Москве (МСК).');
  await select.selectOption('Asia/Yekaterinburg');
  await expect(select).toHaveValue('Asia/Yekaterinburg');
  await expect(select).toHaveCSS('padding-inline-end', '32px');
  await expectNoHorizontalScroll(page);
});

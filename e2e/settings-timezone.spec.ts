import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.use({ timezoneId: 'Asia/Vladivostok' });

for (const role of ['student', 'tutor'] as const) {
  test(`Часовой пояс аккаунта сохраняется, время уроков остаётся по Москве: ${role}`, async ({
    page,
  }) => {
    const prefix = role === 'student' ? '/me' : '/tutor';
    await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
    await login(page, role);
    await page.goto(prefix + '/account/settings');
    const edit = page.getByRole('button', { name: 'Личные данные' });
    await edit.press('Enter');
    const zone = page.getByRole('combobox', { name: 'Часовой пояс' });
    await zone.selectOption('Asia/Vladivostok');
    await zone.press('Tab');
    const save = page.getByRole('button', { name: 'Сохранить', exact: true });
    await expect(save).toBeFocused();
    await save.press('Enter');
    await expect(edit).toBeVisible();
    await page.reload();
    await edit.press('Enter');
    await expect(zone).toHaveValue('Asia/Vladivostok');
    await expectNoHorizontalScroll(page);
    await zone.scrollIntoViewIfNeeded();
    const hint = 'Время уроков указано по Москве (МСК).';
    await expect(page.getByText(hint, { exact: true })).toBeVisible();
    await expect(zone).toHaveAccessibleDescription(hint);
    await page.goto(prefix + '/lessons');
    await expect(page.locator('main .lesson-when b').first()).toHaveText(
      /МСК$/,
    );
    await expectNoHorizontalScroll(page);
  });
}

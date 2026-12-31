import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.use({ timezoneId: 'UTC' });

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
    const hint = role === 'student' ? /Москв.*МСК.*местное время/ : /по Москве.*МСК/;
    await expect(page.getByText(hint)).toBeVisible();
    await expect(zone).toHaveAccessibleDescription(hint);
    await page.goto(prefix + '/lessons');
    const lesson = page.getByRole('main').getByRole('article').filter({ has: page.locator('time[datetime]') }).first();
    const listed = lesson.locator('time[datetime]').first();
    await expect(listed).toBeVisible();
    const instant = new Date((await listed.getAttribute('datetime'))!);
    const clock = (timeZone: string) => new Intl.DateTimeFormat('ru-RU', {
      timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(instant);
    await expect(listed).toContainText(clock('Europe/Moscow') + ' МСК');
    if (role === 'student') {
      await lesson.getByRole('link', { name: /МСК/ }).click();
      const local = page.getByText('В вашем часовом поясе:', { exact: false }).locator('time');
      await expect(local).toHaveAttribute('datetime', instant.toISOString());
      await expect(local).toContainText(clock('Asia/Vladivostok'));
    }
    await expectNoHorizontalScroll(page);
  });
}

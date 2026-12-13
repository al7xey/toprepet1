import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test.use({ timezoneId: 'Europe/Moscow' });

for (const sender of ['student', 'tutor'] as const) {
  test(`перенос (${sender}): закрытие сбрасывает выбор, начавшийся урок не переносится`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
    const student = sender === 'student';
    const own = student ? '/me/lessons/l-1' : '/tutor/lessons/l-1';
    const peer = student ? '/tutor/lessons/l-1' : '/me/lessons/l-1';
    await login(page, sender);
    await page.goto(own);
    const open = page.getByRole('button', { name: /^(Перенести|Предложить перенос)$/ });
    const modal = page.getByRole('dialog');
    const proposedDay = modal.getByRole('tab', { name: /17 янв/ });
    const slot = modal.locator('.slot').first();
    const propose = modal.getByRole('button', { name: 'Предложить это время' });
    await open.focus();
    await page.keyboard.press('Enter');
    await proposedDay.click();
    await slot.click();
    await expect(propose).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(slot).toBeVisible();
    await expect.soft(propose).toBeDisabled({ timeout: 1000 });
    await proposedDay.click();
    await slot.click();
    await expectNoHorizontalScroll(page);
    await propose.click();
    await expect(modal).toBeHidden();
    const pending = page.getByText('Вы предложили перенести урок на', { exact: false });
    await expect(pending).toContainText('17 янв');
    await logout(page);
    await login(page, student ? 'tutor' : 'student');
    await page.goto(peer);
    const accept = page.getByRole('button', { name: 'Принять', exact: true });
    const original = page.locator('.rowline').filter({ hasText: 'Когда (МСК)' });
    await expect(accept).toBeEnabled();
    await expect(original).toContainText(/16 янв.*19:00/);
    await page.clock.setFixedTime(new Date('2029-01-16T16:00:00Z'));
    await page.reload();
    await expect(original).toContainText(/16 янв.*19:00/);
    await expect.soft(accept).toHaveCount(0, { timeout: 1000 });
    await expect.soft(open).toHaveCount(0, { timeout: 1000 });
    await expectNoHorizontalScroll(page);
    await logout(page);
    await login(page, sender);
    await page.goto(own);
    await expect(original).toContainText(/16 янв.*19:00/);
    await expect.soft(pending).toHaveCount(0, { timeout: 1000 });
    await expect.soft(open).toHaveCount(0, { timeout: 1000 });
  });
}

for (const role of ['student', 'tutor'] as const) {
  test(`перенос (${role}): открытое окно закрывается в начале урока без перезагрузки`, async ({ page }) => {
    await page.clock.install({ time: new Date('2029-01-15T10:00:00Z') });
    await login(page, role);
    await page.clock.setSystemTime(new Date('2029-01-16T15:59:30Z'));
    await page.goto(role === 'student' ? '/me/lessons/l-1' : '/tutor/lessons/l-1');
    const open = page.getByRole('button', { name: /^(Перенести|Предложить перенос)$/ });
    await open.click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await page.clock.fastForward(30_000);
    await expect(modal).toBeHidden({ timeout: 2000 });
    await expect(open).toHaveCount(0);
    await expect(page.locator('.rowline').filter({ hasText: 'Когда (МСК)' })).toContainText(/16 янв.*19:00/);
  });
}

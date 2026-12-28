import { expect, test, type Locator } from '@playwright/test';
import { expectProfileScheduleOpen, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.use({ viewport: { width: 1280, height: 600 } });

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL), 'Настоящая мышь и клавиатура в изолированном десктопном демо');
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
});

async function expectLensOn(cell: Locator) {
  await expect.poll(() => cell.evaluate(element => {
    const lens = element.parentElement!.querySelector('.trk-choice-optic')!.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return Math.hypot(lens.x + lens.width / 2 - box.x - box.width / 2, lens.y + lens.height / 2 - box.y - box.height / 2);
  })).toBeLessThan(2);
}

test('Анкета: при смене дня стрелкой линза не остаётся под мышью', async ({ page }) => {
  await page.goto('/teachers/');
  await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).click();
  await expectProfileScheduleOpen(page);
  const dates = page.getByRole('region', { name: 'Расписание занятий' }).getByRole('tablist', { name: 'День' });
  const first = dates.getByRole('tab').first();
  const next = dates.getByRole('tab').nth(1);
  await first.click();
  await page.keyboard.press('ArrowRight');
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute('aria-selected', 'true');
  await expectLensOn(next);

  // The actual pointer still controls previews when the user moves it again.
  await next.hover();
  await first.hover();
  await expectLensOn(first);
  await expect(next).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(1, 1);
  await expectLensOn(next);
});

test('Месяц репетитора: клавиатурный выбор переносит линзу на новую дату', async ({ page }) => {
  await login(page, 'tutor');
  await page.locator('.trk-sidebar a[href$="/tutor/schedule"]').click();
  await page.getByRole('tab', { name: 'Даты', exact: true }).click();
  const first = page.getByRole('button', { name: /^16 января/ });
  const next = page.getByRole('button', { name: /^17 января/ });
  await first.click();
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(next).toHaveAttribute('aria-pressed', 'true');
  await expectLensOn(next);
});

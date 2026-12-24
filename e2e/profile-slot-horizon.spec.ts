import { expect, test } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

test.use({ timezoneId: 'Asia/Vladivostok' });
test('Календарь из каталога: все доступные даты из записи есть в анкете', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2028-12-25T10:00:00Z'));
  await login(page, 'student');
  await page.goto('/teachers');
  await page.locator('a.tc[href$="/ekaterina-morozova/"]').click();
  await page.getByRole('button', { name: 'Расписание', exact: true }).press('Enter');
  await expect(page.getByRole('button', { name: 'Скрыть расписание' })).toHaveAttribute('aria-expanded', 'true');
  const dates = page.locator('.trk-slots .date');
  const slots = page.locator('.trk-slots .slot');
  const labels = () =>
    dates.evaluateAll((items) =>
      items.map((a) => a.getAttribute('aria-label')),
    );
  await dates.first().press('End');
  await expect(dates.last()).toBeFocused();
  await expect(dates.last()).toHaveAttribute('aria-selected', 'true');
  const profileDates = await labels();
  const time = await slots.first().innerText();
  await slots.first().press('Enter');
  await expect(slots.first()).toHaveAttribute('aria-pressed', 'true');
  await expectNoHorizontalScroll(page);
  await page
    .locator('.trh-pf-booking')
    .getByRole('link', { name: 'Записаться на урок', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Запись на урок' }),
  ).toBeVisible();
  await expect(page.locator('.slot[aria-pressed=true]')).toHaveText(time);
  await expect(dates.last()).toHaveAttribute('aria-selected', 'true');
  expect(await labels()).toEqual(profileDates);
  expect(profileDates.length).toBeGreaterThan(7);
  await expectNoHorizontalScroll(page);
});

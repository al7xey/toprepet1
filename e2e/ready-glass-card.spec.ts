import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test.use({ timezoneId: 'America/Los_Angeles' });

test('Готовы помочь: фотография, цена и время внутри одной стеклянной карточки', async ({ page }, info) => {
  test.setTimeout(150000);
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/lessons');
  await page.getByRole('button', { name: '30 минут', exact: true }).click();
  await expect(page.getByText(/Включено до/)).toContainText('13:30 МСК');
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/ready-time-tutor-after-'+info.project.name+'.png'});
  await logout(page);
  await page.goto('/ready');
  const list = page.getByRole('list', { name: 'Репетиторы онлайн' });
  const entry = list.getByRole('listitem').filter({ hasText: 'Екатерина Морозова' });
  await expect(entry.getByText(/₽/)).toBeVisible();
  await expect(entry.locator('time[datetime]')).toHaveText('13:30 МСК');
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/ready-time-public-after-'+info.project.name+'.png'});
  // The card's contact information and deadline belong to one surface.
  await expect(entry.locator('a.tutor-card')).toHaveCSS('background-image', 'none');
  await expect(entry.locator('a.tutor-card')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const contact = entry.getByRole('link', { name: 'Написать в чат', exact: true });
  await expect(contact).toBeVisible();
  expect((await contact.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The token is responsive (clamp(...)), so compare its resolved length,
  // not parseFloat on the uncomputed custom-property expression.
  const radius = await entry.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.borderRadius = 'var(--r-card)';
    el.append(probe);
    const resolved = getComputedStyle(probe).borderTopLeftRadius;
    probe.remove();
    return resolved;
  });
  expect(Number.parseFloat(radius)).toBeGreaterThanOrEqual(24);
  await expect(entry).toHaveCSS('border-radius', radius);
  await expectNoHorizontalScroll(page);
});

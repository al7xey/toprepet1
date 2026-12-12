import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const role of ['student', 'tutor'] as const) {
  const student = role === 'student';
  const base = student ? '/me' : '/tutor';
  test(`TRD-201/204/207: ${role}, подписи и единственный родительский раздел`, async ({ page }) => {
    await login(page, role);
    await page.goto(base + '/account');
    await expect(page.locator('.trk-profile-role')).toHaveText(student ? 'Ученик' : 'Репетитор');
    const mobile = await page.locator('.trk-tabbar').isVisible();
    if (mobile) {
      const tabs = page.locator('.trk-tabbar .tab');
      await expect(tabs).toHaveCount(4);
      for (const tab of await tabs.all()) {
        const label = tab.locator('.trk-dock-label');
        await expect(label).toBeVisible();
        expect(await label.evaluate((node) => {
          const label = node.getBoundingClientRect();
          const item = node.parentElement!.getBoundingClientRect();
          return label.left >= item.left && label.right <= item.right && label.bottom <= item.bottom;
        })).toBe(true);
      }
    }
    await page.goto(student ? '/me/chats/assistant' : '/tutor/materials');
    const current = page.locator((mobile ? '.trk-tabbar' : '.trk-sidebar-nav') + ' a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', student
      ? (mobile ? '/me/chats' : '/me/chats/assistant')
      : (mobile ? '/tutor/account' : '/tutor/students'));
    await expectNoHorizontalScroll(page);
  });
}

test('TRD-241/243/252/256: поиск, выбор диалога, действия без долгого нажатия', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats');
  const search = page.getByRole('searchbox');
  await search.fill('здесь точно нет такого собеседника');
  await page.getByRole('button', { name: 'Показать все диалоги' }).click();
  await expect(search).toHaveValue('');
  await page.locator('.tg-row[href$="/c-1"]').click();
  await expect(page.getByRole('log', { name: /^Переписка:/ })).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) >= 1160) {
    await expect(page.locator('.tg-list')).toBeVisible();
    await expect(page.locator('.tg-row[aria-current="page"]')).toHaveCount(1);
  } else {
    await expect(page.locator('.tg-list')).toBeHidden();
    const more = page.locator('.tg-msg-more').last();
    await expect(more).toHaveCSS('opacity', '1');
    await more.click();
    await expect(page.getByRole('menuitem', { name: 'Ответить' })).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
});

test('TRD-235/237: бюджет заявки не отнимает ширину у предмета', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  const card = page.locator('.trk-request').filter({ has: page.locator('.trk-request-budget') }).first();
  await expect(card).toBeVisible();
  const title = await card.locator('h2').boundingBox();
  const budget = await card.locator('.trk-request-budget').boundingBox();
  if ((page.viewportSize()?.width ?? 0) <= 390) expect(budget!.y).toBeGreaterThan(title!.y + title!.height);
  await expectNoHorizontalScroll(page);
});

test('TRD-272/300: администратор сбрасывает пустой отбор и видит число анкет', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/profiles');
  const summary = page.locator('.trk-queue-summary');
  await expect(summary).toHaveText(/Показано анкет: [1-9]/);
  const initial = await summary.innerText();
  await page.getByRole('searchbox').fill('нет такой анкеты');
  await expect(summary).toHaveText(/Показано анкет: 0 из/);
  await page.getByRole('button', { name: 'Показать все анкеты' }).click();
  await expect(summary).toHaveText(initial);
  await expect(page.locator('.trk-admin-row').first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});

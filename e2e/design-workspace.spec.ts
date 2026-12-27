import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const dockCases = [
  { role: 'student', start: '/me/account', next: '/me/assistant', names: ['Поиск', 'Избранное', 'ИИ-помощник', 'Чаты', 'Профиль'] },
  { role: 'tutor', start: '/tutor/account', next: '/tutor/lessons', names: ['Заявки', 'Занятия', 'Чаты', 'Профиль'] },
  { role: 'admin', start: '/admin/profiles', next: '/admin/cancellations', names: ['Споры', 'Отмены', 'Отзывы', 'Анкеты'] },
];

for (const { role, start, next, names } of dockCases) {
  test(`TRD-205: ${role}, значки внизу, названия доступны без мыши`, async ({ page }) => {
    await login(page, role);
    await page.goto(start);
    const dock = page.locator('nav.trk-tabbar');
    if ((page.viewportSize()?.width ?? 0) > 760) {
      await expect(dock).toBeHidden();
      await expect(page.locator('.trk-sidebar a[aria-current="page"] > span').first()).toBeVisible();
      return;
    }
    const tabs = dock.getByRole('link');
    await expect(tabs).toHaveCount(names.length);
    for (const [index, section] of names.entries()) {
      const tab = tabs.nth(index);
      await expect(tab).toHaveAccessibleName(section === 'Чаты' ? /^Чаты(?:\s*, непрочитанных: \d+)?$/ : section);
      await expect(tab.locator('.i, .avatar')).toBeVisible();
      const bounds = await tab.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const icon = node.querySelector('.i, .avatar')!.getBoundingClientRect();
        const caption = node.querySelector('.fav-dock-caption')?.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        return {
          centered: Math.abs(icon.left + icon.width / 2 - x) <= 1 && (caption ? caption.left >= rect.left-1 && caption.right <= rect.right+1 && icon.bottom <= caption.top+1 : Math.abs(icon.top + icon.height / 2 - y) <= 1),
          reachable: node.contains(document.elementFromPoint(x, y)) && rect.width >= 44 && rect.height >= 44,
        };
      });
      expect(bounds, section).toEqual({ centered: true, reachable: true });
      await expect(tab.locator('.trk-sr')).toHaveCSS('width', '1px');
    }
    await tabs.nth(role === 'student' ? 2 : 1).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(next);
    await expect(dock.locator('a[aria-current="page"]')).toHaveAttribute('href', next);
    await expectNoHorizontalScroll(page);
  });
}

for (const role of ['student', 'tutor'] as const) {
  const student = role === 'student';
  const base = student ? '/me' : '/tutor';
  test(`TRD-201/204/207: ${role}, роль и единственный родительский раздел`, async ({ page }) => {
    await login(page, role);
    await page.goto(base + '/account');
    await expect(page.locator('.trk-profile-role')).toHaveText(student ? 'Ученик' : 'Репетитор');
    const mobile = await page.locator('.trk-tabbar').isVisible();
    await page.goto(student ? '/me/assistant' : '/tutor/materials');
    const current = page.locator((mobile ? '.trk-tabbar' : '.trk-sidebar') + ' a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', student
      ? '/me/assistant'
      : '/tutor/account');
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
    const message = page.locator('.tg-msg').last();
    // На ноутбуке меню появляется при наведении. На сенсорном экране оно видно сразу.
    if (await page.evaluate(() => matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine)').matches)) {
      await message.hover();
    }
    const more = message.locator('.tg-msg-more');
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

for (const { role, start, next } of dockCases) {
  test(`TRD-205: ${role}, одинаковые промежутки и края строк бокового меню`, async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) <= 760, 'на телефоне левое меню скрыто');
    await login(page, role);
    const sidebarStart = role === 'admin' ? start : role === 'tutor' ? '/tutor/profile' : '/me/requests';
    await page.goto(sidebarStart);
    const menu = page.locator('nav.trk-sidebar-nav');
    await expect(menu.locator('[aria-current="page"]')).toHaveAttribute('href', role === 'admin' ? sidebarStart + '?status=review' : sidebarStart);
    const measure = () => menu.evaluate((nav) => {
      const rail = nav.parentElement!;
      const railBox = rail.getBoundingClientRect();
      const railStyle = getComputedStyle(rail);
      const { left, right } = nav.getBoundingClientRect();
      const navStyle = getComputedStyle(nav);
      const scale = nav.getBoundingClientRect().width / parseFloat(navStyle.width);
      const cssPx = (physical: number) => Math.round(physical / scale * 10) / 10;
      const rowLeft = left + (nav.clientLeft + parseFloat(navStyle.paddingLeft)) * scale;
      const rowRight = right - (nav.clientLeft + parseFloat(navStyle.paddingRight)) * scale;
      const rows = [...nav.querySelectorAll('a')];
      const boxes = rows.map((row) => row.getBoundingClientRect());
      const active = nav.querySelector('a[aria-current="page"]')!.getBoundingClientRect();
      const pill = nav.querySelector('.trk-side-pill')!.getBoundingClientRect();
      const gap = cssPx(left - railBox.left) - parseFloat(railStyle.borderLeftWidth);
      const endGap = cssPx(railBox.right - right) - parseFloat(railStyle.borderRightWidth);
      const same = (a: number, b: number) => Math.abs(a - b) <= 0.1;
      return {
        gap, endGap,
        rowGaps: boxes.slice(1).map((box, i) => cssPx(box.top - boxes[i]!.bottom)),
        sameEdges: rows.every((row) => {
          const box = row.getBoundingClientRect();
          return same(box.left, rowLeft) && same(box.right, rowRight)
            && getComputedStyle(row).paddingInlineEnd === getComputedStyle(rows[0]!).paddingInlineEnd;
        }),
        alignedPill: same(pill.left, active.left) && same(pill.right, active.right),
      };
    });
    const check = async () => {
      const expectedGaps = Array<number>(await menu.getByRole('link').count() - 1).fill(4);
      expect(expectedGaps.length).toBeGreaterThan(0);
      await expect.poll(measure).toEqual({
        gap: 8, endGap: 8, rowGaps: expectedGaps, sameEdges: true, alignedPill: true,
      });
    };
    await check();
    const target = menu.locator(`a[href="${next}"]`);
    if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
      await target.hover();
      await check();
    }
    await target.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(next);
    await expect(target).toHaveAttribute('aria-current', 'page');
    await check();
  });
}

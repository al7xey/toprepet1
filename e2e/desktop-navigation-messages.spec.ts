import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

for (const role of ['student', 'tutor', 'admin'] as const) {
  test(`Кабинет: ровное меню и доступ к сообщениям (${role})`, async ({
    page,
  }) => {
    const desktop = page.viewportSize()!.width > 760;
    await login(page, role);
    if (!desktop) {
      await expect(page.locator('.trk-sidebar-nav')).toBeHidden();
      await expectNoHorizontalScroll(page);
      if (role === 'admin') return;
    }
    const menu = page.locator(desktop ? '.trk-sidebar-nav' : '.trk-tabbar');
    await expect(menu).toBeVisible();

    if (desktop) {
      const links = menu.locator('a');
      await expect(menu.locator('[aria-current=page]')).toHaveCount(1);
      const positions = await links.evaluateAll((items) =>
        items.map((item) => {
          const { top, bottom, height } = item.getBoundingClientRect();
          const icon = item.querySelector('.i')!.getBoundingClientRect();
          const label = item.querySelector('span')!.getBoundingClientRect();
          return {
            top,
            bottom,
            height,
            left: label.left,
            gap: label.left - icon.right,
          };
        }),
      );
      expect(positions.length).toBeGreaterThan(1);
      for (let i = 0; i < positions.length; i++) {
        expect(positions[i].left).toBeCloseTo(positions[0].left);
        expect(positions[i].gap).toBeCloseTo(10);
        expect(positions[i].height).toBeGreaterThanOrEqual(44);
        if (i > 0)
          expect(positions[i].top - positions[i - 1].bottom).toBeCloseTo(8);
      }
      const other = menu.locator('a:not([aria-current])').first();
      await other.hover();
      await expect(other).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(menu.locator('.trk-side-pill')).toHaveCSS(
        'background-color',
        'rgba(0, 0, 0, 0)',
      );
      if (role === 'admin') return;
    }
    const messages = menu.locator('a[href$="/chats"]');
    await messages.click();
    await expect(messages).toHaveAttribute('aria-current', 'page');
    const human = page.locator('a.tg-row:not(.as-row)').first();
    await expect(human).toBeVisible();
    if (desktop) {
      await human.hover();
      await expect(human).toHaveCSS('box-shadow', 'none');
      await page.keyboard.press('Tab');
      await human.focus();
      await expect(human).toHaveCSS('outline-style', 'solid');
    }
    await expectNoHorizontalScroll(page);
    const assistant = page.locator('.tg-rows .as-row');
    const field = page.getByLabel('Поиск по сообщениям');
    if (role === 'tutor') {
      await expect(assistant).toHaveCount(0);
      await field.fill('AI');
      await expect(assistant).toHaveCount(0);
      return;
    }
    await expect(assistant).toBeVisible();
    for (const value of ['AI', 'ИИ-чат', 'Ai-репет']) {
      await field.fill(value);
      await expect(assistant).toBeVisible();
      await expect(page.getByText('Диалоги не найдены.')).toHaveCount(0);
    }
    await assistant.click();
    await expect(
      page.getByRole('textbox', { name: 'Сообщение Ai-репету' }),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

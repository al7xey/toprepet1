import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') {
  test.use({ browserName: 'webkit' });
}

for (const viewport of [
  { width: 1024, height: 600 },
  { width: 1440, height: 900 },
]) {
  test(`Диалоги каталога компактны и активны на ${viewport.width}px`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'Экран проверяется явно');
    await page.setViewportSize(viewport);
    await page.goto('/teachers/');
    for (const kind of ['Цена', 'Сортировка', 'Фильтры']) {
      const trigger = page.getByRole('button', {
        name: new RegExp(`^${kind}(?::|$)`),
      });
      await trigger.press('Enter');
      const dialog = page.getByRole('dialog', { name: kind, exact: true });
      const action = dialog.getByRole('button', {
        name: /^(Применить|Закрыть)$/,
      });
      await expect(dialog).toBeVisible();
      await expect(action).toBeInViewport({ ratio: 1 });
      const box = (await dialog.boundingBox())!;
      // The app may reserve a native scrollbar gutter that is not part of the content.
      const content = (await page.locator('.trh-page').boundingBox())!;
      expect(box.x + box.width / 2).toBeCloseTo(
        content.x + content.width / 2,
        0,
      );
      expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);
      expect(box.height).toBeLessThanOrEqual(viewport.height - 24);
      expect((await action.boundingBox())!.width).toBeLessThan(box.width / 2);
      if (kind === 'Цена') expect(box.height).toBeLessThan(400);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
    await expectNoHorizontalScroll(page);
  });
}

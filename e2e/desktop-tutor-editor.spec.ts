import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('редактор анкеты: фото, поля и действия помещаются на пяти шагах', async ({
  page,
}) => {
  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
  await login(page, 'tutor');
  await page.goto('/tutor/profile');
  const edit = page.getByRole('link', { name: 'Редактировать анкету' });
  await expect(edit).toBeVisible();
  await expect(page.locator('.trk-profile-actions .btn').first()).toBeVisible();
  await expectNoHorizontalScroll(page);
  if (desktop) {
    const actions = await page
      .locator('.trk-profile-actions .btn')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect()),
      );
    expect(
      actions.every(
        (item) =>
          item.width <= 280 && item.height >= 44 && item.y === actions[0].y,
      ),
    ).toBe(true);
  }
  await edit.click();
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  await expect(next).toBeVisible();
  if (desktop) {
    const photo = await page.locator('.trk-photo-wrap').boundingBox();
    const name = await page.getByLabel('Имя', { exact: true }).boundingBox();
    expect(photo!.x + photo!.width + 16).toBeLessThanOrEqual(name!.x);
    await expect(next).toBeInViewport({ ratio: 1 });
  }
  for (let step = 1; step <= 5; step++) {
    if (step > 1) await page.goto('/tutor/profile/edit?step=' + step);
    const actions = page.locator('.trk-form .trk-actions .btn');
    await expect(actions.first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    for (const action of await actions.all()) {
      const box = await action.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      if (desktop) expect(box!.width).toBeLessThanOrEqual(320);
      expect(
        await action.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  }
});

test('длинная анкета: прокрутка внутри окна, действия доступны и фокус возвращается', async ({
  page,
}) => {
  await login(page, 'admin');
  await page.goto('/admin/profiles');
  const open = page.getByRole('button', { name: /Открыть анкету:/ }).first();
  await open.focus();
  await open.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.locator('.trk-admin-content summary').click();
  const footer = dialog.locator('.trk-modal-foot');
  await expect(footer).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) > 760) {
    const body = dialog.locator('.trk-modal-body');
    await expect(footer).toBeInViewport({ ratio: 1 });
    await expect(dialog.locator('.trk-modal-head')).toBeInViewport({
      ratio: 1,
    });
    await expect
      .poll(() => dialog.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBeLessThanOrEqual(1);
    const before = await footer.boundingBox();
    await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await footer.boundingBox()).toEqual(before);
  } else {
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeInViewport();
  }
  expect(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});

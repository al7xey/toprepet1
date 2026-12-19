import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
]) {
  test(`TRD-148: включение и сброс «Готовы помочь сейчас» сохраняют выбор гостя, ${width}px`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'Размер окна задаёт сценарий',
    );
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const hero = page.getByRole('region', { name: 'Найдите своего репетитора' });
    // The approved homepage opens the unfiltered catalog via its search form.
    await hero.getByRole('button', { name: 'Найти репетитора', exact: true }).click();
    const search = page.getByRole('main').getByRole('searchbox', {
      name: 'Поиск по предмету, теме или имени преподавателя',
      exact: true,
    });
    await expect(search).toBeEnabled();
    await search.fill('Математика');
    await search.press('Enter');
    await expect(page).toHaveURL(/query=/);
    const filters = page.getByRole('button', { name: 'Фильтры', exact: true });
    await filters.press('Enter');
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('button', { name: 'Математика', exact: true })
      .click();
    await dialog.getByRole('button', { name: 'Применить' }).click();
    await expect(page).toHaveURL(/subject=/);
    const sort = page.getByRole('button', { name: /^Сортировка:/ });
    await sort.click();
    await dialog.getByRole('tab', { name: 'Дешевле' }).click();
    await dialog.getByRole('button', { name: 'Применить' }).click();
    await expect(sort).toHaveAccessibleName('Сортировка: Сначала дешевле');
    const url = page.url();
    const cards = page.locator('a.tc');
    await expect(cards.first()).toBeVisible();
    const id = await cards.first().getAttribute('data-tutor-id');
    const ready = page.getByRole('button', {
      name: 'Готовы помочь сейчас',
      exact: true,
    });
    for (const reload of [true, false]) {
      await ready.press('Enter');
      await expect(page).toHaveURL(/teachers.*ready=1/);
      if (reload) await page.reload();
      await expect(ready).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByText('Репетиторы не найдены', { exact: true })).toBeVisible();
      await ready.press('Enter');
      await expect(page).toHaveURL(url);
      await expect(cards.first()).toHaveAttribute('data-tutor-id', id!);
      await expect(search).toHaveValue('Математика');
      await expect(sort).toHaveAccessibleName('Сортировка: Сначала дешевле');
      await expect(
        page.getByRole('button', { name: 'Убрать фильтр: Математика' }),
      ).toBeVisible();
      await expectNoHorizontalScroll(page);
    }
    // Reload first, then test browser Back: WebKit 2215 can crash on the
    // reverse sequence even on plain HTML (docs/design-qa-matrix.md).
    await cards.first().press('Enter');
    await expect(page.locator('#tutor-name')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.goBack();
    await expect(cards.first()).toBeFocused();
    await expect(page).toHaveURL(url);
    // A separate direct visit in the same session must not inherit the search.
    const direct = await page.context().newPage();
    await direct.setViewportSize({ width, height });
    await direct.goto('/ready');
    await direct
      .getByRole('main')
      .getByRole('link', { name: 'К каталогу', exact: true })
      .click();
    await expect(direct).toHaveURL(/\/teachers\/?$/);
    await expect(direct.getByRole('searchbox')).toHaveValue('');
    await direct.close();
  });
}

test('TRD-148: native search draft survives a catalogue update before its input event', async ({ page }) => {
  const api = process.env.E2E_API_URL;
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(api ?? ''), 'Порядок ответа проверяется на локальном HTTP-стенде');
  await page.setViewportSize({ width: 1440, height: 900 });
  const firstCataloguePage = (url: URL) => url.origin === api &&
    url.pathname === '/tutors' && url.searchParams.get('sort') === 'recommended' &&
    !url.searchParams.has('query') && !url.searchParams.has('cursor');
  let release = () => {};
  const waitForEdit = new Promise<void>((resolve) => { release = resolve; });
  await page.route(firstCataloguePage, async (route) => {
    await waitForEdit;
    await route.continue();
  });
  try {
    await page.goto('/');
    await page.getByRole('region', { name: 'Найдите своего репетитора' })
      .getByRole('button', { name: 'Найти репетитора', exact: true })
      .click();
    const search = page.getByRole('main').getByRole('searchbox', {
      name: 'Поиск по предмету, теме или имени преподавателя', exact: true,
    });
    await expect(search).toBeEnabled();
    await search.focus();
    await expect(page.getByRole('status').filter({ hasText: 'Ищем репетиторов' })).toBeVisible();
    // Model the browser changing its native value before the input event is
    // delivered. An independent results render must not write the old value back.
    await search.evaluate((editor: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
        .set!.call(editor, 'Математика');
    });
    release();
    await expect(page.getByRole('region', { name: 'Преподаватели', exact: true }))
      .toHaveAttribute('aria-busy', 'false');
    await expect(search).toHaveValue('Математика');
    await search.press('Enter');
    await expect.poll(() => new URL(page.url()).searchParams.get('query')).toBe('Математика');
  } finally {
    release();
  }
});

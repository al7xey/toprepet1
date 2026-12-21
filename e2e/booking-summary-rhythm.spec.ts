import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

async function bounds(locator: Locator) {
  return locator.evaluate((node) => {
    const { top, bottom, left, height } = node.getBoundingClientRect();
    // Opening the native disclosure scrolls it into view, so compare document coordinates.
    return {
      top: top + window.scrollY,
      bottom: bottom + window.scrollY,
      left,
      height,
    };
  });
}

for (const kind of ['regular', 'intro']) {
  test(`Итог записи (${kind}): правила, согласие и ошибка не сливаются`, async ({
    page,
    baseURL,
  }) => {
    const local = /^http:\/\/127\.0\.0\.1:\d+$/;
    const api = process.env.E2E_API_URL;
    test.skip(
      !local.test(baseURL ?? '') || (!!api && !local.test(api)),
      'Только локальный стенд',
    );
    await login(page, 'student');
    await page.goto('/book/ekaterina-morozova?kind=' + kind);
    await page.locator('button.slot:not([disabled])').first().click();
    const card = page.locator('.trk-summary');
    const help = card.getByText(/^Запись подтвердится сразу/);
    const payment = card.getByText(/^Оплата напрямую/);
    const rules = card.locator('details');
    const toggle = rules.locator('summary');
    const body = rules.locator('p');
    const consentSurface = card.locator('.p-student-book-consent');
    const consent = card.getByRole('checkbox', { name: /Согласен/ });
    const label = card
      .locator('label')
      .filter({ has: page.getByRole('checkbox') });
    const submit = card.getByRole('button', { name: /^Записаться/ });
    await expect(submit).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    const price = await bounds(card.locator('.trk-total'));
    const info = await bounds(help);
    if (kind === 'regular') {
      const note = await bounds(payment);
      expect(note.top - price.bottom).toBeGreaterThanOrEqual(8);
      expect(info.top - note.bottom).toBeGreaterThanOrEqual(16);
    } else {
      await expect(payment).toHaveCount(0);
      await expect(card.locator('.trk-total')).toContainText('Бесплатно');
      expect(info.top - price.bottom).toBeGreaterThanOrEqual(16);
    }
    await expect(body).toBeHidden();
    for (const expanded of [false, true]) {
      if (expanded) {
        await toggle.press('Enter');
        await expect(body).toBeVisible();
        expect(
          (await bounds(body)).top - (await bounds(toggle)).bottom,
        ).toBeGreaterThanOrEqual(4);
        expect(
          (await bounds(rules)).bottom - (await bounds(body)).bottom,
        ).toBeGreaterThanOrEqual(16);
      }
      const disclosure = await bounds(rules);
      const check = await bounds(label);
      const action = await bounds(submit);
      expect((await bounds(toggle)).height).toBeGreaterThanOrEqual(44);
      expect(check.height).toBeGreaterThanOrEqual(44);
      expect(disclosure.top - info.bottom).toBeGreaterThanOrEqual(16);
      expect(check.top - disclosure.bottom).toBeGreaterThanOrEqual(16);
      expect(action.top - check.bottom).toBeGreaterThanOrEqual(16);
      // Compare peer surfaces; the checkbox has padding inside its own panel.
      const surface = await bounds(consentSurface);
      const inset = await consentSurface.evaluate((element) => {
        // DOMRect includes the approved desktop scale; computed padding is in layout pixels.
        const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--interface-scale')) || 1;
        return parseFloat(getComputedStyle(element).paddingInlineStart) * scale;
      });
      expect(check.left - surface.left).toBeCloseTo(inset, 0);
      for (const block of [info, disclosure, surface, action])
        expect(Math.abs(block.left - price.left)).toBeLessThanOrEqual(1);
      await expect(consent).not.toBeChecked();
      await expectNoHorizontalScroll(page);
    }
    await submit.press('Enter');
    await expect(consent).toBeFocused();
    const error = card.getByText('Подтвердите согласие', { exact: true });
    await expect(error).toBeInViewport({ ratio: 1 });
    expect(
      (await bounds(error)).top - (await bounds(label)).bottom,
    ).toBeGreaterThanOrEqual(8);
    expect(
      (await bounds(submit)).top - (await bounds(error)).bottom,
    ).toBeGreaterThanOrEqual(16);
    await page.keyboard.press('Space');
    await expect(consent).toBeChecked();
    await expect(error).toBeHidden();
    await toggle.press('Enter');
    await expect(body).toBeHidden();
    await expect(consent).toBeChecked();
    await submit.click({ trial: true });
  });
}

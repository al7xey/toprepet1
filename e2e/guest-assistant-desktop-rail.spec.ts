import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('гостевой помощник: диалог и история используют всю рабочую колонку', async ({ page }, testInfo) => {
  test.skip(Boolean(testInfo.project.use.isMobile), 'Десктопная ширина и точный указатель');
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/assistant/');
  const chat = page.getByRole('region', { name: 'Гостевой чат' });
  await expect(chat).toBeVisible();
  if (process.env.TOPREPET_UI_PROOF) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${process.env.TOPREPET_UI_PROOF}-guest-chat.png`, animations: 'disabled' });
  }
  const mainWidth = await chat.evaluate(el => {
    const parent = el.parentElement!;
    const css = getComputedStyle(parent);
    const parentContent = parent.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    return el.clientWidth / parentContent;
  });
  const button = chat.getByRole('button', { name: /История/ });
  await button.press('Enter');
  const history = chat.getByRole('complementary', { name: 'История гостевых чатов' });
  await expect(history).toBeVisible();
  if (process.env.TOPREPET_UI_PROOF) {
    await page.screenshot({ path: `${process.env.TOPREPET_UI_PROOF}-guest-history.png`, animations: 'disabled' });
  }
  const [zone, panel] = await Promise.all([chat.boundingBox(), history.boundingBox()]);
  expect(zone).not.toBeNull();
  expect(panel!.width / zone!.width).toBeGreaterThan(.97);
  expect(mainWidth).toBeGreaterThan(.96);
  await expectNoHorizontalScroll(page);
});

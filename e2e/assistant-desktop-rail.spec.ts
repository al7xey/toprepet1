import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const width of [1440, 1920]) {
  test(`ИИ-помощник ${width}px: разговор и поле используют одну широкую колонку`, async ({ page }, testInfo) => {
    test.skip(Boolean(testInfo.project.use.isMobile), 'Десктопная ширина и точный указатель');
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'student');
    await page.goto('/me/chats/assistant');
    const conversation = page.locator('.as-conversation');
    const transcript = conversation.locator('.as-thread');
    const composer = conversation.locator('.as-compose .tg-compose-row');
    const input = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
    await expect(input).toBeVisible();
    await input.fill('Как найти процент от числа?');
    await expect(input).toHaveValue('Как найти процент от числа?');
    await expect(input).toBeInViewport();
    await page.evaluate(() => document.fonts.ready);
    if (process.env.TOPREPET_UI_PROOF) {
      await page.screenshot({ path: `${process.env.TOPREPET_UI_PROOF}-${width}.png`, animations: 'disabled' });
    }
    const [frame, entry, messages] = await Promise.all([
      conversation.boundingBox(),
      composer.boundingBox(),
      transcript.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const scale = rect.width / (el as HTMLElement).offsetWidth;
        return rect.left + parseFloat(getComputedStyle(el).paddingInlineStart) * scale;
      }),
    ]);
    expect(frame).not.toBeNull();
    expect(entry).not.toBeNull();
    expect(entry!.width / frame!.width).toBeGreaterThan(.9);
    expect(Math.abs(messages - entry!.x)).toBeLessThan(3);
    await expectNoHorizontalScroll(page);
  });
}

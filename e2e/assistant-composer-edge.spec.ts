import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const mode of ['guest', 'student'] as const) {
  for (const project of ['desktop', 'phone'] as const) {
    test(`поле ИИ (${mode}, ${project}): один край до и после фокуса`, async ({ page, baseURL }, info) => {
      test.skip(info.project.name !== project || Boolean(process.env.E2E_API_URL), 'Изолированное локальное демо');
      await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
      if (mode === 'student') await login(page, 'student');
      await page.goto(mode === 'student' ? '/me/chats/assistant' : '/assistant/');
      const box = page.locator(mode === 'student' ? '.as-compose' : '.guest-compose').locator('.tr-chat-entry');
      const field = box.getByRole('textbox');
      await expect(field).toBeVisible();
      const colors = () => box.evaluate(element => {
        const s = getComputedStyle(element);
        return { shade: s.boxShadow, edge: s.borderTopColor, ring: s.outlineStyle, offset: parseFloat(s.outlineOffset) };
      });
      const quiet = await colors();
      await field.focus();
      await expect(field).toBeFocused();
      await field.fill('Проверка оформления: черновик не отправляется.');
      const active = await colors();
      if (process.env.TOPREPET_UI_PROOF) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `${process.env.TOPREPET_UI_PROOF}-${mode}-${project}.png`, animations: 'disabled' });
      }
      expect(quiet.shade).toBe('none');
      expect(quiet.edge).not.toBe('rgba(0, 0, 0, 0)');
      expect(active.shade).toBe('none');
      expect(active.edge).toBe('rgba(0, 0, 0, 0)');
      expect(active.ring).toBe('solid');
      expect(active.offset).toBeCloseTo(-2, 1);
      await expectNoHorizontalScroll(page);
    });
  }
}

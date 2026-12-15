import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.describe('TRD-138: цены в одном ряду каталога выровнены', () => {
  test.skip(({ isMobile }) => isMobile, 'Десктоп без эмуляции телефона');
  for (const width of [961, 980, 1024, 1440, 1920]) {
    test(`строка цены не зависит от высоты описания, ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await login(page, 'student');
      await logout(page);
      await page.goto('/teachers/');
      await expect(page.locator('.tutor-card').nth(1)).toBeVisible();
      const mixed = await page.locator('.tutor-card').nth(1).getAttribute('data-tutor-id');
      await page.evaluate(id => {
        const key = 'toprepet-mock-v5';
        const state = JSON.parse(localStorage.getItem(key)!);
        const tutor = state.tutors.find((item: { id: string }) => item.id === id);
        tutor.durations = [45];
        localStorage.setItem(key, JSON.stringify(state));
      }, mixed);
      await page.reload();
      const cards = page.getByRole('region', { name: 'Преподаватели', exact: true });
      await expect(cards).toHaveAttribute('aria-busy', 'false');
      await expect(cards.locator('.tutor-card').nth(1)).toBeVisible();
      await expect(cards.locator('.tutor-card').nth(1).locator('.tutor-card-lesson')).toContainText('45');
      await page.evaluate(() => document.fonts.ready);
      const result = await cards.locator('.tutor-card').evaluateAll(elements => {
        const first = elements[0].getBoundingClientRect();
        // Lopsided descriptions must not break vertical comparison of offers.
        return elements.filter(el => Math.abs(el.getBoundingClientRect().top - first.top) < 1).map((el, i) => {
          const description = el.querySelector('.tutor-card-description')!;
          description.textContent = i === 0 ? 'Краткий анонс' : 'Готовлю к экзаменам. Разбираем трудные темы, учимся решать задачи и составляем план занятий.';
          return [el, description] as const;
        }).map(([el, desc]) => {
          const price = el.querySelector('.trh-price')!.getBoundingClientRect();
          return { offset: price.bottom, descriptionHeight: desc.getBoundingClientRect().height };
        });
      });
      if (width === 1440 && process.env.E2E_CATALOG_SHOT) {
        await page.screenshot({ path: testInfo.outputPath("catalog.png") });
      }
      expect(result.length).toBeGreaterThan(1);
      expect(result[0].descriptionHeight).toBeLessThan(result[1].descriptionHeight);
      expect(Math.max(...result.map(x => x.offset)) - Math.min(...result.map(x => x.offset))).toBeLessThanOrEqual(1);
      await expectNoHorizontalScroll(page);
    });
  }
});

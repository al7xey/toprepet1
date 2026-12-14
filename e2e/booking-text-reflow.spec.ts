import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const viewport of [
  { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 },
  { width: 1024, height: 768 }, { width: 1440, height: 900 },
]) {
  test.describe(`Форма записи · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });

    test('TRD-458: время и цена целиком при увеличении текста', async ({ page, baseURL }, info) => {
      test.skip(info.project.name !== 'desktop' || !!process.env.E2E_API_URL ||
        !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Локальная демоверсия, размеры заданы явно');
      await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
      await login(page, 'student');
      for (const kind of ['regular', 'intro']) {
        await page.goto('/book/ekaterina-morozova?kind=' + kind);
        const slot = page.locator('.slot:enabled').first();
        await slot.press('Enter');
        await expect(slot).toHaveAttribute('aria-pressed', 'true');
        const summary = page.locator('.trk-summary');
        await summary.locator('summary').press('Enter');
        await expect(summary.locator('details p')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);

        // Масштабируем только текст, а не размеры контейнеров.
        await page.locator('.trk-book-flow *').evaluateAll(nodes => {
          const labels = nodes.filter(el => Array.from(el.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()));
          const sizes = labels.map(el => parseFloat(getComputedStyle(el).fontSize));
          labels.forEach((el, i) => (el as HTMLElement).style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
        });
        const when = summary.locator('.rowline').filter({ hasText: 'Когда' }).locator('b');
        const time = (await slot.innerText()).trim();
        await expect(when).toContainText(time);
        expect(await when.evaluate((el, value) => {
          const range = document.createRange();
          const start = el.textContent!.indexOf(value);
          range.setStart(el.firstChild!, start);
          range.setEnd(el.firstChild!, start + value.length);
          return range.getClientRects().length;
        }, time)).toBe(1);

        await page.keyboard.press('Tab');
        await expect(summary.getByRole('checkbox')).toBeFocused();
        await page.keyboard.press('Space');
        await page.keyboard.press('Tab');
        const submit = summary.getByRole('button', { name: /^Записаться/ });
        await expect(submit).toBeFocused();
        await expect.poll(() => submit.evaluate(el => {
          const box = el.getBoundingClientRect();
          const dock = document.querySelector('.trk-tabbar')?.getBoundingClientRect();
          const x = box.left + box.width / 2;
          return box.height >= 44 && (!dock?.width || dock.top - box.bottom >= 8) &&
            [box.top + 3, box.bottom - 3].every(y => el.contains(document.elementFromPoint(x, y)));
        })).toBe(true);
        await expectNoHorizontalScroll(page);

        // Стресс-тест максимальной цены только в DOM, без записи и смены тарифа.
        if (kind === 'regular') await summary.locator('.trk-price-xl').evaluate(el => { el.textContent = '100\u00a0000\u00a0₽'; });
        const broken = await page.locator('.trk-book-flow :is(.slot, .trk-total b)').evaluateAll(nodes =>
          nodes.filter(el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getClientRects().length > 1 || el.scrollWidth > el.clientWidth + 1 ||
              (el.matches('.slot') && (el.clientHeight < 44 || el.clientWidth < 44));
          }).map(el => el.textContent),
        );
        expect(broken).toEqual([]);
        await expectNoHorizontalScroll(page);
      }
    });
  });
}

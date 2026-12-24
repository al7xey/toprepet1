import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const viewport of [
  { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 },
  { width: 1024, height: 768 }, { width: 1440, height: 900 },
]) {
  test.describe(`Открытая анкета · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });

    test('TRD-154/155: знакомство с преподавателем и доступ к расписанию', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размеры заданы явно');
      await page.goto('/teachers/');
      await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).click();
      await expect(page.getByRole('heading', { name: 'Анна Соколова', level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalScroll(page);

      const contact = page.getByRole('button', { name: 'Написать', exact: true });
      const schedule = page.getByRole('region', { name: 'Расписание занятий' });
      await expect(contact).toBeInViewport({ ratio: 1 });
      const action = (await contact.boundingBox())!;
      expect(action.height).toBeGreaterThanOrEqual(44);
      const jump = page.getByRole('button', { name: 'Расписание', exact: true });
      const rate = page.locator('.profile-fee');
      await expect(rate).toBeVisible();
      await expect(jump).toBeVisible();
      await expect(schedule).toHaveCount(0);
      await expect(jump).toHaveAttribute('aria-expanded','false');
      await expect(contact.locator('svg,.i')).toHaveCount(0);
      await expect(jump.locator('svg,.i')).toHaveCount(0);
      const scheduleAction=(await jump.boundingBox())!;
      expect(scheduleAction.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(scheduleAction.width-action.width)).toBeLessThan(2);
      expect(scheduleAction.y).toBeGreaterThanOrEqual(action.y+action.height);
      if (viewport.width>1080) {
        const panel=(await page.locator('.trh-pf-scheduling').boundingBox())!;
        expect(panel.width).toBeGreaterThanOrEqual(300);
        const photo=(await page.locator('.trh-pf-photo').boundingBox())!;
        expect(photo.y).toBeCloseTo(panel.y,0);
      }
      await jump.click();
      await expect(schedule).toBeVisible();
      await expect(page.getByRole('button',{name:'Скрыть расписание'})).toHaveAttribute('aria-expanded','true');
      const lesson=page.getByRole('link',{name:'Записаться на урок',exact:true});
      await expect(lesson).toHaveAttribute('href',/kind=regular/);
      await expect(lesson.locator('svg,.i')).toHaveCount(0);
      const box=(await lesson.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(box.width-(await page.locator('.trh-pf-actions').boundingBox())!.width)).toBeLessThan(2);
      await expectNoHorizontalScroll(page);
    });

    test('TRD-458: при 200% текста даты, время и цена не распадаются на цифры', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размеры заданы явно');
      await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
      await page.goto('/teachers/anna-sokolova/');
      await page.getByRole('button',{name:'Расписание',exact:true}).click();
      const calendar = page.getByRole('region', { name: 'Расписание занятий' });
      const time = calendar.locator('.slot').first();
      await expect(time).toBeVisible();
      await expect(page.locator('.profile-fee b')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      // Имитируем увеличение именно текста, без изменения ширины окна.
      await page.locator('.trh-pf *').evaluateAll(nodes => {
        const labels = nodes.filter(el => Array.from(el.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()));
        const sizes = labels.map(el => parseFloat(getComputedStyle(el).fontSize));
        labels.forEach((el, i) => (el as HTMLElement).style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
      });
      if(process.env.UX_EVIDENCE && viewport.width===320){await time.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await page.screenshot({path:process.env.UX_EVIDENCE+'/calendar-zoom-320.png'});}
      const broken = await page.locator('.trh-pf :is(.date b, .slot, .profile-fee b, .rowline > .tn, .rowline > .u-ok):visible').evaluateAll(nodes =>
        nodes.filter(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const box = el.closest('button') ?? el;
          return range.getClientRects().length > 1 || box.scrollWidth > box.clientWidth + 1;
        }).map(el => el.textContent),
      );
      expect(broken).toEqual([]);
      const small = await calendar.locator('.date, .slot').evaluateAll(nodes =>
        nodes.some(el => el.clientWidth < 44 || el.clientHeight < 44),
      );
      expect(small).toBe(false);
      await calendar.getByRole('tab', { selected: true }).press('Tab');
      await expect(time).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(time).toHaveAttribute('aria-pressed', 'true');
      await expectNoHorizontalScroll(page);
    });
  });
}

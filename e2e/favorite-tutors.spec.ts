import { test, expect } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Использует только локальные демоданные');
for (const width of [320, 390, 430, 768, 1440]) {
  test.describe(`Избранное · ${width}`, () => {
    test.use({viewport:{width,height:900},isMobile:width <= 430,hasTouch:width <= 430});
    test('Сохранить, открыть из меню, убрать и вернуться', async ({ page, browserName }) => {
      const snap = async (scene: string) => {
        if (!process.env.FAVORITES_EVIDENCE) return;
        await page.screenshot({path: process.env.FAVORITES_EVIDENCE + '/' + browserName + '-' + width + '-' + scene + '.png'});
      };
      await login(page, 'student');
      await page.goto('/teachers');
      const card = page.locator('.fav-card-wrap').first();
      const item = card.locator('[data-tutor-id]');
      const id = await item.getAttribute('data-tutor-id');
      const heart = card.getByRole('button');
      await expect(heart).toBeEnabled();
      await expect(page.getByRole('region',{name:'Преподаватели',exact:true})).toHaveAttribute('aria-busy','false');
      await snap('catalog');
      if (width <= 430) await heart.tap(); else await heart.click();
      await expect(heart).toHaveAttribute('aria-pressed','true');
      await expect(page).toHaveURL(/\/teachers\/?$/);
      const nav = width <= 760 ? page.locator('.trk-tabbar') : page.locator('.trk-sidebar');
      if (width <= 760) {
        await expect(nav.getByRole('link')).toHaveCount(5);
        await expect(nav.getByRole('link').nth(2)).toHaveAttribute('href','/me/assistant');
      }
      await nav.getByRole('link', {name:'Избранное', exact:true}).click();
      await expect(page.getByRole('heading', {name:'Избранное',exact:true})).toBeVisible();
      await expect(page.locator('.fav-card-wrap')).toHaveCount(1);
      await snap('favorites');
      await page.reload();
      await page.locator(`[data-tutor-id="${id}"]`).click();
      const profileHeart = page.getByRole('button',{name:/Убрать из избранного:/});
      await expect(profileHeart).toHaveAttribute('aria-pressed','true');
      await snap('profile');
      await profileHeart.click();
      await expect(page.getByRole('button',{name:/Добавить в избранное:/})).toHaveAttribute('aria-pressed','false');
      await page.goBack();
      await expect(page.getByText('Пока никого не сохранили',{exact:true})).toBeVisible();
      await expect(page.getByRole('link',{name:'Найти репетитора'})).toBeVisible();
      await expectNoHorizontalScroll(page);
    });
  });
}

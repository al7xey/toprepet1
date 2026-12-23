import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const width of [320, 390, 1024, 1440]) {
  test('Портрет, доступ к расписанию и черновик: ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 400 ? 844 : 900 });
    await page.goto('/teachers/ekaterina-morozova/');
    const portrait = await page.locator('.trh-pf-photo').boundingBox();
    expect(portrait).not.toBeNull();
    if (width >= 1024) {
      expect(portrait!.height).toBeGreaterThan(portrait!.width);
      expect(portrait!.width).toBeGreaterThan(145);
    } else {
      const sheet = (await page.locator('.trh-pf-sheet').boundingBox())!;
      expect(sheet.y).toBeLessThan(portrait!.y + portrait!.height);
      const fee = (await page.locator('.profile-fee').boundingBox())!;
      expect(fee.y - (sheet.y + sheet.height)).toBeGreaterThanOrEqual(8);
    }
    const schedule = page.getByRole('button', {name: 'Расписание', exact: true});
    await schedule.click();
    await expect(page.getByRole('region', { name: 'Расписание занятий' }).getByRole('tab').first()).toBeVisible();
    await page.getByRole('button', {name:'Написать', exact:true}).click();
    const recipient = page.getByRole('heading', { level: 2, name:'Екатерина Морозова' });
    await expect(recipient).toBeVisible();
    const size = await recipient.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const title = await page.getByRole('heading', { level: 1 }).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeLessThan(title);
    const editor = page.getByRole('textbox', {name:'Ваше сообщение'});
    const action = page.getByRole('button', {name:'Войти и продолжить'});
    await expect(action).toBeDisabled();
    await editor.fill('Можно обсудить подготовку?');
    await expect(action).toBeEnabled();
    const box = (await page.locator('.trk-input-box').filter({ has: editor }).boundingBox())!, button = (await action.boundingBox())!;
    expect(button.y - box.y - box.height).toBeGreaterThanOrEqual(8);
    expect(Math.abs(box.width - button.width)).toBeLessThanOrEqual(2);
    const back = (await page.getByRole('link', { name: 'К анкете' }).boundingBox())!;
    const heading = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    expect(Math.abs(back.x - (await page.locator('.first-message-page').boundingBox())!.x)).toBeLessThanOrEqual(3);
    expect(Math.abs(heading.x + heading.width / 2 - (back.x + (await page.locator('.first-message-page').boundingBox())!.width / 2))).toBeLessThanOrEqual(3);
    await expectNoHorizontalScroll(page);
    await action.click();
    await expect(page).toHaveURL(/\/login\?next=/);
  });
}

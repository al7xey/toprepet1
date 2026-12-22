import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('chat names get the full first line without displacing unread counts or time', async ({page}, info) => {
  test.setTimeout(180000);
  await login(page, 'student', 'demo', 60000);
  for (const width of (info.project.name === 'phone' ? [390] : [1024,1440])) {
    await page.setViewportSize({width,height:900});
    await page.goto(width >= 1160 ? '/me/chats/c-1' : '/me/chats');
    const names = page.locator('.tg-person-name');
    await expect(names.first()).toBeVisible({timeout:60000});
    for (const name of await names.all()) {
      const row = name.locator('..');
      const time = row.locator('time');
      if(await time.count()) {
        const a = await name.boundingBox(), b = await time.boundingBox();
        expect(b!.y).toBeGreaterThanOrEqual(a!.y+a!.height-1);
      }
      if(width === 1440) {
        expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      }
    }
    if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/chat-name-after-'+width+'.png'});
  }
});

import { expect, test } from '@playwright/test';

test('Двукратное визуальное увеличение и узкая компоновка: поиск, фильтры и вход', async ({page,browserName,baseURL})=>{
  test.skip(browserName!=='chromium'||Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Только локальное демо Chromium');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:640,height:800});
  await page.goto('/login');
  const cdp=await page.context().newCDPSession(page);
  // Chromium pinch zoom is real visual viewport magnification; it does not emulate desktop layout zoom.
  await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
  await expect.poll(()=>page.evaluate(()=>window.visualViewport?.scale)).toBe(2);
  const email=page.getByLabel('Почта',{exact:true});
  await email.focus();await page.keyboard.type('learner@example.invalid');await expect(email).toHaveValue('learner@example.invalid');
  await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
  // Separately check actual narrow layout/reflow, rather than substituting zoom for responsive width.
  for(const width of [640,320]){
    await page.setViewportSize({width,height:800});await page.goto('/teachers/');
    const filter=page.getByRole('button',{name:/^Фильтры/}).first();
    await expect(filter).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await page.keyboard.press('Tab');
    for(let n=0;n<80 && !await filter.evaluate(el=>document.activeElement===el);n++)await page.keyboard.press('Tab');
    await expect(filter).toBeFocused();await expect(filter).toBeInViewport({ratio:.95});
    await page.keyboard.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(filter).toBeFocused();
  }
});

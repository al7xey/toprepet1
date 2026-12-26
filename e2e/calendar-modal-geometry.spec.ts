import {expect,test} from '@playwright/test';
import {login} from './helpers';
for(const width of [320,390,430,768,1440]) test('Перенос урока: целые даты и ширина шторки · '+width,async({page,baseURL},info)=>{
  test.skip(!['desktop', 'webkit'].includes(info.project.name)||!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное демо.');
  await page.setViewportSize({width,height:width<768?844:900});
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'tutor');
  await page.goto('/tutor/lessons/l-1');
  await page.getByRole('button',{name:'Предложить перенос'}).click();
  const dialog=page.getByRole('dialog');
  const picker=dialog.locator('.trk-slots'), row=picker.locator('.dates');
  await expect(row).toBeVisible();
  const vb=await row.evaluate(el=>{
    const bar=el.getBoundingClientRect();const dates=[...el.querySelectorAll('.date')].map(e=>e.getBoundingClientRect());
    const visible=dates.filter(d=>d.right>bar.left+.5&&d.left<bar.right-.5);
    return {diff:Math.abs(bar.width-el.parentElement!.getBoundingClientRect().width), overflow:visible.at(-1)!.right-bar.right};
  });
  expect(vb.diff).toBeLessThan(1);expect(vb.overflow).toBeLessThan(1);
  await dialog.locator('.slot:enabled').first().click();
  await expect(dialog.locator('.slot[aria-pressed=true]')).toBeVisible();
});

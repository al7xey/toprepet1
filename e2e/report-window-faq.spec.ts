import {expect, test} from '@playwright/test';

test('public help describes the real report window from lesson end',async({page},info)=>{
  test.setTimeout(150000);
  await page.goto('/help');
  const faq=page.locator('details').filter({hasText:'Что делать, если занятие не состоялось?'});
  await faq.locator('summary').waitFor({timeout:60000});
  await faq.locator('summary').click();await faq.scrollIntoViewIfNeeded();
  if (process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/report-deadline-'+process.env.UX_PHASE+'-'+info.project.name+'.png'});
  await expect(faq.locator('p')).toContainText('24 часов после окончания урока');
});

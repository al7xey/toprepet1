import {expect, test} from '@playwright/test';
import {login} from './helpers';

test('free introductions do not falsely promise that a review will open later',async({page},info)=>{
  test.setTimeout(180000); await login(page,'student','demo',60000);
  await page.goto('/me/lessons/l-3/review');
  const notice=page.locator('.trk-note').filter({has:page.getByRole('link',{name:'К уроку'})});
  await notice.waitFor();
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/intro-review-'+process.env.UX_PHASE+'-'+info.project.name+'.png'});
  await expect(notice).toContainText('После бесплатного знакомства отзыв оставить нельзя.');
  await expect(page.getByRole('textbox')).toHaveCount(0); await notice.getByRole('link').click(); await expect(page).toHaveURL(/\/me\/lessons\/l-3\/?$/);
});

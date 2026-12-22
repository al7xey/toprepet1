import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('past suggestions remain history, not booking actions; accepted quote survives choosing another time',async({page},info)=>{
  test.setTimeout(180000); await login(page,'student','demo',60000);
  const old='2020-07-14T15:00:00Z', upcoming='2035-07-14T15:00:00Z';
  await page.evaluate(({old,upcoming})=>{
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const replies=s.responses.filter((r:{requestId:string})=>r.requestId==='r-1');
    Object.assign(replies[0],{status:'accepted',message:'Один из двух вариантов прошёл',slots:[old,upcoming]});
    Object.assign(replies[1],{status:'accepted',message:'Оба варианта прошли',slots:[old]});
    localStorage.setItem(key,JSON.stringify(s));
  },{old,upcoming});
  await page.goto('/me/requests/r-1');
  const mixed=page.locator('.p-response-card').filter({hasText:'Один из двух'});
  const expired=page.locator('.p-response-card').filter({hasText:'Оба варианта'});
  await expect(mixed).toBeVisible({timeout:45000});
  if(process.env.UX_PHASE==='before') {
    await expect(mixed.locator('a[href*="2020-"]')).toHaveCount(1);
    await expect(expired.locator('a[href*="2020-"]')).toHaveCount(1);
  } else {
    await expect(mixed.locator('a[href*="2020-"]')).toHaveCount(0);
    await expect(mixed.locator('a[href*="2035-"]')).toHaveCount(1);
    const live=expired.getByRole('link',{name:'Выбрать другое время'});
    await expect(live).toHaveAttribute('href',/\/book\/[^?]+\?kind=regular&request=r-1$/);
  }
  if(process.env.UX_EVIDENCE) { await expired.scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.UX_EVIDENCE+'/expired-offer-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'}); }
});

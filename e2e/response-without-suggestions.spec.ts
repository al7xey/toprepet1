import {expect,test} from '@playwright/test';
import {login} from './helpers';
test('an accepted quote without suggested dates opens its own booking calendar',async({page},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo only.');test.setTimeout(180000);await login(page,'student','demo',60000);
  await page.evaluate(()=>{const k='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(k)!);const r=s.responses.find((r:{requestId:string})=>r.requestId==='r-1');Object.assign(r,{status:'accepted',message:'Дату выберите в расписании',slots:[],price:1370});localStorage.setItem(k,JSON.stringify(s));});
  await page.goto('/me/requests/r-1');const card=page.locator('.p-response-card').filter({hasText:'Дату выберите в расписании'});await expect(card).toBeVisible({timeout:45000});const calendar=card.getByRole('link',{name:'Выбрать время',exact:true});await expect(calendar).toHaveCount(process.env.UX_PHASE==='before'?0:1);await card.scrollIntoViewIfNeeded();
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/unscheduled-quote-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
  if(process.env.UX_PHASE==='before')return;await calendar.click();await expect(page).toHaveURL(/\/book\/[^?]+\?.*request=r-1/);await expect(page.getByText(/1\s?370\s?₽/).first()).toBeVisible({timeout:45000});
});

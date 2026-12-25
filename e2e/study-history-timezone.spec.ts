import { expect, test } from '@playwright/test';
import { login } from './helpers';

test.use({timezoneId:'America/Los_Angeles'});
test('Результат и история показывают одну дату в часовом поясе профиля',async({page,baseURL},info)=>{
  const api=process.env.E2E_API_URL, local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(api??'')||!local.test(baseURL??''),'Изолированное локальное приложение');
  await login(page,'student');
  const at='2026-01-01T22:30:00Z', result={title:'Проценты',subject:'Математика',subjectKey:'math',slug:'percent',score:9,total:10,checkedAt:at,bundled:true};
  await page.route(api+'/auth/me',async route=>{
    const current=await route.fetch();
    await route.fulfill({response:current,json:{...await current.json(),timezone:'Europe/Moscow'}});
  });
  await page.route(api+'/me/study-results',route=>route.fulfill({json:[result]}));
  await page.route(api+'/me/study-attempts?**',route=>route.fulfill({json:{items:[{...result,id:'synthetic',wrongPositions:[1]}],hasNext:false}}));
  await page.goto('/me/account#study-results');await page.reload();
  const region=page.getByRole('region',{name:'Результаты тестов'});
  await region.getByText('История попыток',{exact:true}).click();
  const summary=region.locator('ul time'), ledger=region.locator('ol time');
  await expect(summary).toHaveAttribute('datetime',at);await expect(ledger).toHaveAttribute('datetime',at);
  const exp=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',year:'numeric'}).format(new Date(at));
  await expect(summary).toContainText(exp);
  await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
  const share=region.getByRole('button',{name:'Поделиться результатом'});
  await expect.poll(()=>share.evaluate(n=>{
    const rect=n.getBoundingClientRect();
    const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    return n===hit||n.contains(hit);
  })).toBe(true);
  if(process.env.STUDY_HISTORY_CAPTURE&&info.project.name==='chromium') await region.screenshot({path:process.env.STUDY_HISTORY_CAPTURE,animations:'disabled'});
  await expect(ledger).toContainText(exp);await expect(ledger).toContainText('01:30');
});

import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import type {WeekSchedule} from '../frontend/src/new-design/api/types';
const host=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test('Потерянный ответ недели проверяется чтением, новая правка остается '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Temporary synthetic Django only');
  await page.setViewportSize({width,height:width===1440?900:844});await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/tutor/schedule?view=week');
  const path=api+'/tutor/schedule',headers={Origin:baseURL!};const original=(await(await page.request.get(path)).json()) as WeekSchedule;
  const monday=page.getByLabel('Понедельник, начало').first(),tuesday=page.getByLabel('Вторник, начало').first();const mondayOld=await monday.inputValue(),tuesdayOld=await tuesday.inputValue();const mondayNew=mondayOld==='16:00'?'17:00':'16:00',tuesdayNew=tuesdayOld==='18:00'?'17:00':'18:00';
  let writes=0,reads=0,blocked=false;
  await page.route(path,async r=>{if(r.request().method()==='GET'){reads++;return blocked?r.fulfill({status:503,json:{message:'Проверка часов недоступна'}}):r.continue()};if(r.request().method()!=='PUT')return r.continue();writes++;if(writes>1)return r.continue();const actual=await r.fetch();expect(actual.status()).toBe(200);blocked=true;return r.fulfill({status:503,json:{message:'Подтверждение сохранения потеряно'}});});
  try{
    await monday.selectOption(mondayNew);await page.getByRole('button',{name:'Сохранить расписание',exact:true}).click();
    const alert=page.getByRole('alert');await expect(alert).toBeVisible();if(process.env.WEEK_CONFIRM_CAPTURE)await page.screenshot({path:process.env.WEEK_CONFIRM_CAPTURE+'-'+width+'.png'});
    const verify=page.getByRole('button',{name:'Проверить сохранение',exact:true});await expect(verify).toBeVisible();await expect(page.getByRole('button',{name:'Сохранить расписание',exact:true})).toHaveCount(0);
    const saved=(await(await page.request.get(path)).json()) as WeekSchedule;expect(saved.days[0].intervals[0].from).toBe(mondayNew);expect(saved.days[1].intervals[0].from).toBe(tuesdayOld);
    await tuesday.selectOption(tuesdayNew);await page.getByRole('tab',{name:'Записи',exact:true}).click();await expect(page.getByText('Сохранение рабочих часов недели не подтверждено.',{exact:true})).toBeVisible();await expect(page.getByText(/^Часы работы:/)).toHaveCount(0);
    await page.getByRole('tab',{name:'Неделя',exact:true}).click();await expect(tuesday).toHaveValue(tuesdayNew);await expect(verify).toBeVisible();const prior=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(prior);await expect(verify).toBeEnabled();expect(writes).toBe(1);
    blocked=false;await verify.click();await expect(verify).toHaveCount(0);await expect(monday).toHaveValue(mondayNew);await expect(tuesday).toHaveValue(tuesdayNew);const save=page.getByRole('button',{name:'Сохранить расписание',exact:true});await expect(save).toBeEnabled();expect(writes).toBe(1);
    const confirmed=(await(await page.request.get(path)).json()) as WeekSchedule;expect(confirmed.days[1].intervals[0].from).toBe(tuesdayOld);await save.click();await expect(save).toBeDisabled();expect(writes).toBe(2);const finished=(await(await page.request.get(path)).json()) as WeekSchedule;expect(finished.days[1].intervals[0].from).toBe(tuesdayNew);await expectNoHorizontalScroll(page);
  }finally{await page.request.put(path,{headers,data:original});}
});

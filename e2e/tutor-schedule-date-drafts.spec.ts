import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
const host=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test('Несохраненные часы не теряются при выборе другой даты и месяца '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Temporary synthetic Django only');
  await page.setViewportSize({width,height:width===1440?900:844});await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/tutor/schedule?view=dates');
  const next=page.getByRole('button',{name:'Следующий месяц',exact:true}),prev=page.getByRole('button',{name:'Предыдущий месяц',exact:true});await next.click();
  const d14=page.locator('.trk-month-day').filter({hasText:/^14$/}),d15=page.locator('.trk-month-day').filter({hasText:/^15$/});
  const key14=(await d14.getAttribute('data-choice'))!,key15=(await d15.getAttribute('data-choice'))!;
  const save=page.getByRole('button',{name:'Сохранить',exact:true}),mode=page.getByRole('button',{name:'Заменить часы',exact:true});
  await d14.click();await mode.click();await page.getByLabel('С',{exact:true}).selectOption('08:00');await expect(save).toBeEnabled();
  await d15.click();await page.getByRole('button',{name:'Выходной',exact:true}).click();await expect(save).toBeEnabled();
  await next.click();await prev.click();await d14.click();
  if(process.env.DATE_DRAFT_CAPTURE)await page.screenshot({path:process.env.DATE_DRAFT_CAPTURE+'-switch-'+width+'.png'});
  await expect(mode).toHaveAttribute('aria-pressed','true');await expect(page.getByLabel('С',{exact:true})).toHaveValue('08:00');await expect(d14).toHaveAccessibleName(/черновик/i);await expect(d15).toHaveAccessibleName(/черновик/i);
  const before=await(await page.request.get(api+'/tutor/schedule/exceptions')).json() as {date:string}[];expect(before.some(item=>[key14,key15].includes(item.date))).toBe(false);
  await d15.click();await expect(page.getByRole('button',{name:'Выходной',exact:true})).toHaveAttribute('aria-pressed','true');await page.getByRole('button',{name:'Сбросить изменения',exact:true}).click();await expect(d15).not.toHaveAccessibleName(/черновик/i);
  await d14.click();await save.click();await expect(d14).not.toHaveAccessibleName(/черновик/i);await expect(d14).toHaveAccessibleName(/часы изменены/);
  const result=await(await page.request.get(api+'/tutor/schedule/exceptions')).json() as {date:string;kind:string;intervals:{from:string;to:string}[]}[];
  expect(result.find(item=>item.date===key14)).toEqual(expect.objectContaining({kind:'replace',intervals:[{from:'08:00',to:'14:00'}]}));expect(result.some(item=>item.date===key15)).toBe(false);await expectNoHorizontalScroll(page);
  await page.request.delete(api+'/tutor/schedule/exceptions/'+key14,{headers:{Origin:baseURL!}});
});

for(const width of [390,1440])test('Фоновое сохранение даты с потерянным подтверждением не сбрасывает другой черновик '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Temporary synthetic Django only');
  await page.setViewportSize({width,height:width===1440?900:844});await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/tutor/schedule?view=dates');
  await page.getByRole('button',{name:'Следующий месяц',exact:true}).click();const day=width===390?16:18;const d16=page.locator('.trk-month-day').filter({hasText:new RegExp('^'+day+'$')}),d17=page.locator('.trk-month-day').filter({hasText:new RegExp('^'+(day+1)+'$')});
  const key16=(await d16.getAttribute('data-choice'))!,key17=(await d17.getAttribute('data-choice'))!,list=api+'/tutor/schedule/exceptions';let writes=0,reads=0,blocked=false,committed=false,release!:()=>void;
  await page.route(list+'/'+key16,async r=>{expect(r.request().method()).toBe('PUT');writes++;const actual=await r.fetch();expect(actual.status()).toBe(200);committed=true;await new Promise<void>(resolve=>{release=resolve});blocked=true;return r.fulfill({status:503,json:{message:'Подтверждение сохранения потеряно'}});});
  await page.route(list,r=>{if(r.request().method()==='GET'){reads++;if(blocked)return r.fulfill({status:503,json:{message:'Проверка пока недоступна'}})}return r.continue()});
  await d16.click();await page.getByRole('button',{name:'Выходной',exact:true}).click();await page.getByRole('button',{name:'Сохранить',exact:true}).click();await expect.poll(()=>committed).toBe(true);
  await d17.click();await page.getByRole('button',{name:'Заменить часы',exact:true}).click();await page.getByLabel('С',{exact:true}).selectOption('07:00');
  const prior=reads;release();await expect.poll(()=>blocked).toBe(true);await d16.click();await expect(page.locator('.ms-day-panel .trk-loading')).toHaveCount(0);
  if(process.env.DATE_DRAFT_CAPTURE)await page.screenshot({path:process.env.DATE_DRAFT_CAPTURE+'-background-'+width+'.png'});
  const check=page.getByRole('button',{name:'Проверить сохранение',exact:true});await expect(check).toBeVisible();expect(reads).toBeGreaterThan(prior);expect(writes).toBe(1);
  const before=reads;await check.click();await expect.poll(()=>reads).toBeGreaterThan(before);await expect(check).toBeEnabled();expect(writes).toBe(1);blocked=false;await check.click();await expect(check).toHaveCount(0);await expect(d16).toHaveAccessibleName(/выходной/);await expect(d16).not.toHaveAccessibleName(/черновик/i);
  await d17.click();await expect(page.getByLabel('С',{exact:true})).toHaveValue('07:00');await expect(d17).toHaveAccessibleName(/черновик/i);await expectNoHorizontalScroll(page);
  const actual=await(await page.request.get(list)).json() as {date:string;kind:string}[];expect(actual.find(item=>item.date===key16)?.kind).toBe('off');expect(actual.some(item=>item.date===key17)).toBe(false);await page.request.delete(list+'/'+key16,{headers:{Origin:baseURL!}});
});

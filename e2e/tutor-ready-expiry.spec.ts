import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('Открытая отметка готовности завершается в тот же момент, что в списке ученика',async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  await login(page,'tutor');
  const current=new Date('2029-01-15T10:00:05Z').getTime(),expires=current+12000;
  await page.clock.install({time:current});
  await page.evaluate(expires=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    s.learning??={records:[],shares:[],ready:{},materials:{}};
    s.learning.ready['ekaterina-morozova']=new Date(expires).toISOString();
    localStorage.setItem(key,JSON.stringify(s));
  },expires);
  await page.goto('/tutor/lessons');
  const panel=page.locator('.mr-ready-panel');
  await expect(panel.getByText('Активна',{exact:true})).toBeVisible();
  await page.clock.runFor(14000);
  if(process.env.UX_READY_CAPTURE)await page.screenshot({path:process.env.UX_READY_CAPTURE,animations:'disabled'});
  await expect(panel.getByRole('button',{name:'Выключить'})).toHaveCount(0,{timeout:1500});
  await panel.getByRole('button',{name:'30 минут',exact:true}).click();
  await expect(panel.getByText('Активна',{exact:true})).toBeVisible();
  await expect(panel.locator('time')).toHaveText('13:30 МСК');
});

test('Отметка, выключенная в другом окне, не остается активной после возвращения',async({page,context,baseURL})=>{
  const host=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!host.test(baseURL??'')||(!!process.env.E2E_API_URL&&!host.test(process.env.E2E_API_URL)),'Изолированное демо либо Django с одноразовой БД');
  await login(page,'tutor');
  await page.goto('/tutor/lessons');
  const panel=page.locator('.mr-ready-panel');
  await panel.getByRole('button',{name:'30 минут',exact:true}).click();
  await expect(panel.getByText('Активна',{exact:true})).toBeVisible();
  const publicList=await context.newPage();await publicList.goto('/ready');
  const listing=publicList.getByRole('listitem').filter({hasText:'Екатерина Морозова'});
  await expect(listing).toBeVisible();
  const second=await context.newPage();
  await second.goto('/tutor/lessons');
  await second.locator('.mr-ready-panel').getByRole('button',{name:'Выключить'}).click();
  await expect(second.locator('.mr-ready-panel').getByRole('button',{name:'30 минут',exact:true})).toBeVisible();
  await second.close();await page.bringToFront();
  // Headless drivers do not deliver visibilitychange consistently after closing
  // a tab. Deliver the same browser notification; do not mock the status API.
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(panel.getByRole('button',{name:'30 минут',exact:true})).toBeVisible();
  await expect(panel.getByText('Активна',{exact:true})).toHaveCount(0);
  await publicList.bringToFront();await publicList.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(listing).toHaveCount(0);
});

test('Пустой список готовых помочь сам показывает появившегося репетитора',async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  await login(page,'student');
  await page.clock.install({time:new Date('2029-01-15T10:00:00Z')});
  await page.goto('/ready');
  await expect(page.getByText('Сейчас нет свободных репетиторов',{exact:true})).toBeVisible();
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    s.learning??={records:[],shares:[],ready:{},materials:{}};
    s.learning.ready['ekaterina-morozova']=new Date(Date.now()+1_800_000).toISOString();
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.clock.runFor(61000);
  const row=page.getByRole('listitem').filter({hasText:'Екатерина Морозова'});
  await expect(row).toBeVisible({timeout:2000});
  await expect(row.getByRole('link',{name:'Написать в чат'})).toBeVisible();
  if(process.env.UX_READY_LIST_CAPTURE)await page.screenshot({path:process.env.UX_READY_LIST_CAPTURE,animations:'disabled'});
});

test('Ученик видит, когда преподаватель включил готовность в отдельной HTTP-сессии',async({page,browser,baseURL})=>{
  const host=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!host.test(baseURL??'')||!host.test(process.env.E2E_API_URL??''),'Изолированный Django с одноразовой БД');
  const teacher=await browser.newContext({baseURL});
  try {
    const profile=await teacher.newPage();
    await login(profile,'tutor');await profile.goto('/tutor/lessons');
    const activate=profile.getByRole('button',{name:'30 минут',exact:true});
    await expect(activate).toBeVisible();
    await page.clock.install({time:Date.now()});await page.goto('/ready');
    await expect(page.getByText('Сейчас нет свободных репетиторов',{exact:true})).toBeVisible();
    await activate.click();await expect(profile.getByText('Активна',{exact:true})).toBeVisible();
    const response=page.waitForResponse(r=>r.url().endsWith('/ready-tutors')&&r.status()===200);
    await page.clock.runFor(61000);await response;
    const row=page.getByRole('listitem').filter({hasText:'Екатерина Морозова'});
    await expect(row.getByRole('link',{name:'Написать в чат'})).toBeVisible();
    await profile.getByRole('button',{name:'Выключить'}).click();await expect(activate).toBeVisible();
  } finally { await teacher.close(); }
});

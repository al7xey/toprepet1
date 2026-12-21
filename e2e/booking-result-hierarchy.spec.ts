import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

for (const [state,title] of [['confirmed','Запись подтверждена'],['pending','Ждём подтверждения'],['cancelled','Запись отменена']] as const) {
  test(`результат записи: статус, время и действие видны сразу (${state})`, async ({page,baseURL}, info) => {
    test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),'Только локальные синтетические записи');
    const origin=new URL(baseURL!).origin;
    await page.route(url=>/^https?:$/.test(url.protocol) && url.origin!==origin,route=>route.abort());
    await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
    await login(page,'student');
    await page.evaluate((status)=>{
      const key='toprepet-mock-v5';
      const stored=JSON.parse(localStorage.getItem(key) ?? '{}');
      const seed=stored.lessons.find((item:{id:string})=>item.id==='l-1');
      stored.lessons.push({...seed,id:'hierarchy-'+status,start:'2029-01-16T14:00:00.000Z',status,
        confirmBy:status==='pending'?'2029-01-15T14:00:00.000Z':undefined});
      localStorage.setItem(key,JSON.stringify(stored));
    },state);
    await page.goto('/book/ekaterina-morozova/done?lesson=hierarchy-'+state);
    const main=page.getByRole('main');
    const booking=main.getByRole('link',{name:'Открыть запись',exact:true});
    await expect(booking).toHaveAttribute('href','/me/lessons/hierarchy-'+state,{timeout:15000});
    const proof=process.env.TOPREPET_BOOKING_HIERARCHY_PROOF;
    if(proof) await page.screenshot({path:`${proof}-${info.project.name}-${state}.png`,animations:'disabled'});
    await expect(main.getByRole('heading',{level:1})).toHaveText(title);
    await expect(main.locator('a.btn-primary')).toHaveText(['Открыть запись']);
    await expect(booking).toBeInViewport({ratio:.99});
    const day=main.locator('.p-book-outcome-when time');
    await expect(day).toHaveText(/16 янв.*17:00/);
    await expect(day).toHaveAttribute('datetime','2029-01-16T14:00:00.000Z');
    await expect(main.getByRole('heading',{name:'Что дальше',exact:true})).toHaveCount(0);
    const allLessons=main.getByRole('link',{name:'К урокам',exact:true});
    await expect(allLessons).toHaveAttribute('href',state==='cancelled'?'/me/lessons?scope=past':'/me/lessons');
    if(state==='pending'){
      await expect(main.locator('.p-book-outcome-note')).toContainText('Ждём ответ репетитора');
      await expect(main.locator('.p-book-outcome-note time')).toHaveText(/15 янв.*17:00/);
      await expect(main.getByText('Уточните в чате', {exact:false})).toHaveCount(0);
    }
    if(state==='cancelled') await expect(main.getByRole('link',{name:'Открыть чат',exact:true})).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    if(state==='confirmed'){
      await booking.click();
      await expect(page).toHaveURL(/\/me\/lessons\/hierarchy-confirmed$/);
    }
    if(state==='cancelled'){
      await allLessons.click();
      await expect(page).toHaveURL(/\/me\/lessons\?scope=past$/);
      await expect(main.locator('a[href*="hierarchy-cancelled"]')).toBeVisible();
    }
  });
}

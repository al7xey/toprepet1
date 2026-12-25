import {expect, test} from '@playwright/test';
import type { ChatReport, Review } from '../frontend/src/new-design/api/types';
import {login} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const review: Review & {tutorName:string} = {
  id:'review-fixture',lessonId:null,tutorId:'tutor-fixture',authorName:'Ученик стенда',authorNote:'',rating:5,text:'Синтетический отзыв для локальной проверки очереди.',status:'pending',createdAt:'2026-12-01T10:00:00Z',reply:null,revision:1,tutorName:'Репетитор стенда'
};
const report: ChatReport = {
  id:'report-fixture',reason:'Синтетическая жалоба для локальной проверки поиска.',blocked:false,studentName:'Ученик стенда',tutorName:'Репетитор стенда',fromRole:'student',createdAt:'2026-12-01T10:00:00Z',resolvedAt:null,assigneeName:null,assignedToMe:false,outcome:null
};
const capture=process.env.ADMIN_QUEUE_CAPTURE;
for(const width of [390,1440]){
  test(`Очереди профилей и отзывов закрываются при утрате доступа на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическими данными');
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'admin');
    const actual=await page.request.get(api+'/admin/profiles');
    expect(actual.ok()).toBe(true);
    const profiles=await actual.json();
    expect(profiles.length).toBeGreaterThan(0);
    for(const kind of ['profiles','reviews'] as const){
      const response=kind==='profiles'?profiles:[review];
      let status=200;
      const endpoint=api+'/admin/'+kind;
      await page.route(endpoint,route=>route.fulfill({status,json:status===200?response:{message:'Доступ временно недоступен'}}));
      await page.goto('/admin/'+kind);
      const refresh=page.getByRole('button',{name:kind==='profiles'?'Обновить список':'Обновить очередь',exact:true});
      const row=kind==='profiles'?page.locator('.trk-admin-row').first():page.getByText(review.text,{exact:true});
      await expect(row).toBeVisible();
      if(kind==='reviews'){
        await page.getByRole('button',{name:'Нужна доработка'}).click();
        const draft=page.getByLabel('Что нужно исправить');
        await draft.fill('Сохранить локальное замечание.');
        status=503;await refresh.click();
        await expect(page.getByRole('alert')).toBeVisible();
        await expect(draft).toHaveValue('Сохранить локальное замечание.');
        status=200;await page.getByRole('button',{name:'Повторить',exact:true}).click();
        await expect(draft).toHaveValue('Сохранить локальное замечание.');
        await expect(refresh).toBeVisible();
      }
      status=403;await refresh.click();
      await expect(page.getByRole('alert')).toBeVisible();
      if(capture)await page.screenshot({path:capture+'-'+kind+'-'+width+'.png'});
      await expect(row).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Повторить',exact:true})).toHaveCount(0);
      await expect(page.getByRole('link',{name:'На главную',exact:true})).toBeVisible();
      if(kind==='profiles')await expect(page.getByLabel('Поиск анкеты')).toHaveCount(0);
      await page.unroute(endpoint);
    }
  });
  test(`Повторный поиск жалобы по тому же номеру обновляет результат на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическими данными');
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'admin');
    let reads=0,available=false,denied=false;
    await page.route(url=>url.origin===api&&url.pathname==='/admin/chat-reports',route=>{
      const id=new URL(route.request().url()).searchParams.get('id');
      if(id===report.id)reads++;
      return route.fulfill(denied?{status:403,json:{message:'Доступ закрыт'}}:{json:{items:id===report.id&&available?[report]:[],nextCursor:null}});
    });
    await page.goto('/admin/chat-reports');
    await page.getByLabel('Номер обращения').fill(report.id);
    const find=page.getByRole('button',{name:'Найти',exact:true});
    await find.click();
    await expect(page.getByText('Жалоба с таким номером не найдена',{exact:true})).toBeVisible();
    expect(reads).toBe(1);
    available=true;
    await find.click();
    try { await expect.poll(()=>reads,{timeout:1500}).toBe(2); await expect(page.getByText(report.reason,{exact:true})).toBeVisible(); }
    finally { if(capture)await page.screenshot({path:capture+'-report-'+width+'.png'}); }
    await expect(page.getByLabel('Номер обращения')).toHaveValue(report.id);
    denied=true;await find.click();
    await expect(page.getByRole('heading',{name:'Доступ к очереди закрыт'})).toBeVisible();
    await expect(page.getByText(report.reason,{exact:true})).toHaveCount(0);
    await expect(find).toHaveCount(0);
    expect(reads).toBe(3);
  });
}

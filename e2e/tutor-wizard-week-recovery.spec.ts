import {expect, test} from '@playwright/test';
import type {TutorProfileDraft} from '../frontend/src/new-design/api/types';
import {login} from './helpers';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440]){
  test(`Ошибка расписания не блокирует другие шаги анкеты на ${width}px`, async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетической анкетой');
    const moderated=width===390;
    await page.setViewportSize({width,height:width===390?844:900});await login(page,'tutor');
    const profile=await (await page.request.get(api+'/tutor/profile')).json() as TutorProfileDraft;
    let persisted={...profile, ...(moderated?{publicationPolicy:'moderated' as const,lessonFormat:'online' as const}: {})};
    let available=false, reads=0, writes=0, profileWrites=0;
    const actualWeek=await (await page.request.get(api+'/tutor/schedule')).json();
    await page.route(api+'/tutor/profile',route=>{
      if(route.request().method()==='PATCH'){profileWrites++;persisted={...persisted,...route.request().postDataJSON()};}
      return route.fulfill({json:persisted});
    });
    await page.route(api+'/tutor/schedule',route=>{
      if(route.request().method()==='PUT'){writes++;return route.fulfill({json:actualWeek});}
      reads++;return route.fulfill(available?{json:actualWeek}:{status:503,json:{message:'Расписание временно недоступно'}});
    });
    await page.goto('/tutor/profile/edit?step=3');
    await expect.poll(()=>reads).toBe(1);
    await expect(page.getByRole('heading',{name:'Сколько стоят занятия'})).toBeVisible();
    if(process.env.WIZARD_WEEK_CAPTURE)await page.screenshot({path:process.env.WIZARD_WEEK_CAPTURE+'-'+width+'.png'});
    const price=page.getByLabel(moderated?'Цена за 60 минут, ₽':'Цена за урок, ₽',{exact:true});
    await price.fill('1775');
    await page.getByRole('button',{name:'Дальше',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Когда вы свободны'})).toBeVisible();
    await expect(page.getByText('Не удалось загрузить расписание.',{exact:false})).toBeVisible();
    expect(profileWrites).toBe(1);expect(persisted.price).toBe(1775);expect(writes).toBe(0);
    if(process.env.WIZARD_WEEK_CAPTURE)await page.screenshot({path:process.env.WIZARD_WEEK_CAPTURE+'-schedule-'+width+'.png'});
    if(moderated){
      await page.getByRole('button',{name:'Пропустить расписание',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Документы и публикация'})).toBeVisible();
      await expect(page.getByText('Не удалось проверить',{exact:true})).toBeVisible();
      expect(writes).toBe(0);
      await page.getByRole('button',{name:'Назад',exact:true}).click();
    }else{
      await expect(page.getByRole('button',{name:'Дальше',exact:true})).toBeDisabled();
    }
    available=true;
    await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await expect(page.getByText('Не удалось загрузить расписание.',{exact:false})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Дальше',exact:true})).toBeEnabled();
    await page.getByRole('button',{name:'Дальше',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Документы и публикация'})).toBeVisible();
    expect(writes).toBe(1);
  });
}

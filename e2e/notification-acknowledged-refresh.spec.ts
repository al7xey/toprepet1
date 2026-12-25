import {expect, test} from '@playwright/test';
import type {Notification} from '../frontend/src/new-design/api/types';
import {login} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const previous:Notification={id:'notice-local',kind:'system',title:'Памятка перед занятиями',text:'Проверьте звук и камеру.',at:'2026-12-01T10:00:00Z',read:false,link:null};
const newer:Notification={id:'notice-new',kind:'system',title:'Новое уведомление',text:'Появилось после отметки прочтения.',at:'2026-12-02T10:00:00Z',read:false,link:null};

for(const width of [390,1440]){
  test(`Подтверждённая отметка прочтения не повторяется после сбоя сверки на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическими уведомлениями');
    const role=width===390?'student':'tutor';
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,role);
    const notes=api+'/me/notifications';
    let writes=0,refreshes=0,marked=false,refreshOK=false;
    await page.route(notes,route=>{
      if(!marked)return route.fulfill({json:[previous]});
      refreshes++;
      return route.fulfill(refreshOK?{json:[{...previous,read:true},newer]}:{status:503,json:{message:'Временная ошибка чтения'}});
    });
    const mutation=width===390?notes+'/read':notes+'/'+previous.id+'/read';
    await page.route(mutation,route=>{
      expect(route.request().method()).toBe('POST');
      writes++;marked=true;return route.fulfill({status:204});
    });
    await page.goto(role==='student'?'/me/notifications':'/tutor/notifications');
    const bulk=page.getByRole('button',{name:'Прочитать все',exact:true});
    const single=page.getByRole('button',{name:'Прочитать: '+previous.title});
    await (width===390?bulk:single).click();
    await expect(page.getByRole('alert')).toBeVisible();
    if(process.env.NOTICE_ACK_CAPTURE)await page.screenshot({path:process.env.NOTICE_ACK_CAPTURE+'-'+width+'.png'});
    await expect(page.getByRole('alert')).toContainText('Отметка сохранена.');
    await expect(page.getByRole('alert')).toContainText('Не удалось обновить список.');
    await expect(bulk).toBeDisabled();
    await expect(single).toBeDisabled();
    expect(writes).toBe(1);expect(refreshes).toBe(1);
    // Stale data is explicitly marked and the retry performs a GET only.
    refreshOK=true;
    await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(single).toHaveCount(0);
    const newAction=page.getByRole('button',{name:'Прочитать: '+newer.title});
    await expect(newAction).toBeEnabled();
    await expect(bulk).toBeEnabled();
    await expect(page.getByText('Непрочитанное',{exact:true})).toHaveCount(1);
    expect(writes).toBe(1);expect(refreshes).toBe(2);
  });
}

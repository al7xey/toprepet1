import {expect, test} from '@playwright/test';
import type {Review} from '../frontend/src/new-design/api/types';
import {login} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const review:Review={id:'review-local',lessonId:null,tutorId:'ekaterina-morozova',authorName:'Ученик стенда',authorNote:'Английский язык',rating:5,text:'Спасибо за интересные занятия!',status:'published',reply:null,createdAt:'2026-12-01T10:00:00Z'};
const answer='Спасибо за отзыв! Рада вашим успехам.';
for(const width of [390,1440]) {
  test(`Неопределённая публикация ответа: сверка без повтора POST на ${width}px`, async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическим отзывом');
    const saved=width===390;
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'tutor');
    let writes=0,reads=0,available=false;
    let record=review;
    await page.route(api+'/me/reviews',route=>route.fulfill({json:[record]}));
    await page.route(api+'/reviews/'+review.id,route=>{
      reads++;
      return route.fulfill(available?{json:record}:{status:503,json:{message:'Не удалось получить отзыв'}});
    });
    await page.route(api+'/reviews/'+review.id+'/reply',route=>{
      expect(route.request().method()).toBe('POST');
      expect(route.request().postDataJSON().text).toBe(answer);
      writes++;
      if(saved||writes>1)record={...review,reply:answer};
      return writes===1?route.abort('failed'):route.fulfill({json:record});
    });
    await page.goto('/tutor/reviews');
    await page.getByRole('button',{name:'Ответить',exact:true}).click();
    const field=page.getByRole('textbox',{name:'Ответ на отзыв'});
    const publish=page.getByRole('button',{name:'Опубликовать ответ',exact:true});
    await field.fill(answer);await publish.click();
    await expect(page.getByRole('alert')).toBeVisible();
    if(process.env.REPLY_CONFIRM_CAPTURE)await page.screenshot({path:process.env.REPLY_CONFIRM_CAPTURE+'-'+width+'.png'});
    await expect(page.getByRole('alert')).toContainText('Не удалось проверить публикацию');
    await expect(field).toHaveValue(answer);await expect(field).not.toBeEditable();
    await expect(publish).toHaveCount(0);
    const check=page.getByRole('button',{name:'Проверить публикацию',exact:true});
    await check.click();await expect(check).toBeEnabled();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(writes).toBe(1);expect(reads).toBe(2);
    available=true;await check.click();
    if(!saved){
      await expect(field).toBeEditable();await expect(field).toHaveValue(answer);
      await expect(publish).toBeEnabled();expect(writes).toBe(1);
      await publish.click();
    }
    await expect(page.locator('.trk-reply')).toContainText(answer);
    await expect(page.getByRole('button',{name:'Ответить',exact:true})).toHaveCount(0);
    expect(writes).toBe(saved?1:2);expect(reads).toBe(3);
  });
}

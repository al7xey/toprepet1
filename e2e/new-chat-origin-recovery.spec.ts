import {expect, test} from '@playwright/test';
import type { Lesson, TutorSummary } from '../frontend/src/new-design/api/types';
import {login} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440]){
  test(`Недоступный новый чат возвращает к исходному разделу на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическими данными');
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'student');
    const upcoming=await page.request.get(api+'/me/lessons?scope=upcoming');
    const past=await page.request.get(api+'/me/lessons?scope=past');
    expect(upcoming.ok()&&past.ok()).toBe(true);
    const lessons:Lesson[]=[...(await upcoming.json()),...(await past.json())];
    const lesson=lessons[0];expect(lesson).toBeTruthy();
    const roster: TutorSummary[]=[{tutorId:lesson.tutorId,name:lesson.tutorName,photo:lesson.tutorPhoto,subject:lesson.subject,lessonsCount:1,lastLesson:lesson.start,profileVisible:true,conversationId:null}];
    await page.route(api+'/me/tutors',route=>route.fulfill({json:roster}));
    let opens=0,mode=503;
    await page.route(api+'/conversations',route=>{
      if(route.request().method()!=='POST')return route.continue();
      expect(route.request().postDataJSON()).toEqual({tutorId:lesson.tutorId});
      opens++;
      return route.fulfill({status:mode,json:{message:'Синтетический ответ о доступе'}});
    });
    const origin='/me/tutors';
    await page.goto(origin);
    await page.getByRole('link',{name:'Написать',exact:true}).click();
    const retry=page.getByRole('button',{name:'Повторить',exact:true});
    await expect(retry).toBeVisible();
    mode=403; await retry.click();
    const alert=page.getByRole('alert').filter({has:page.getByRole('heading',{name:'Переписка недоступна',exact:true})});
    await expect(alert).toBeVisible();
    if(process.env.CHAT_ORIGIN_CAPTURE)await page.screenshot({path:process.env.CHAT_ORIGIN_CAPTURE+'-roster-'+width+'.png'});
    await expect(alert.getByRole('button',{name:'Повторить'})).toHaveCount(0);
    await expect(alert.getByRole('link',{name:'К моим репетиторам'})).toHaveAttribute('href',origin);
    await alert.getByRole('link',{name:'К моим репетиторам'}).click();
    await expect(page.getByRole('heading',{name:'Мои репетиторы',exact:true})).toBeVisible();
    expect(opens).toBe(2);

    const lessonPath='/me/lessons/'+encodeURIComponent(lesson.id);
    mode=404;
    await page.goto(lessonPath);
    await page.getByRole('link',{name:'Написать',exact:true}).click();
    await expect(alert).toBeVisible();
    if(process.env.CHAT_ORIGIN_CAPTURE)await page.screenshot({path:process.env.CHAT_ORIGIN_CAPTURE+'-lesson-'+width+'.png'});
    await expect(alert.getByRole('link',{name:'К уроку'})).toHaveAttribute('href',lessonPath);
    await alert.getByRole('link',{name:'К уроку'}).click();
    await expect.poll(()=>new URL(page.url()).pathname).toBe(lessonPath);
    await expect(page.getByRole('link',{name:'Написать',exact:true})).toBeVisible();
    expect(opens).toBe(3);

    await page.goto('/me/chats/new?tutor='+encodeURIComponent(lesson.tutorId));
    await expect(alert.getByRole('link',{name:'К каталогу'})).toHaveAttribute('href','/teachers');
    expect(opens).toBe(4);
  });
}

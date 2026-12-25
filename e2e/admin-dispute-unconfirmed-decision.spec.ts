import {expect, test} from '@playwright/test';
import type {Dispute,Lesson} from '../frontend/src/new-design/api/types';
import {login,expectNoHorizontalScroll} from './helpers';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const lesson:Lesson={id:'lesson-dispute-local',kind:'regular',tutorId:'tutor-local',tutorName:'Преподаватель стенда',tutorPhoto:'',studentId:'student-local',studentName:'Ученик стенда',subject:'Математика',start:'2026-12-01T10:00:00Z',durationMin:60,status:'disputed',price:1200,tutorPrice:1200,payment:'none'};
const fixture:Dispute={id:'dispute-local',lessonId:lesson.id,reason:'Синтетическое обращение',text:'Тестовое описание спора.',status:'tutor_replied',createdAt:'2026-12-02T10:00:00Z',tutorReply:'Тестовый ответ преподавателя.',resolution:null};
const second={...fixture,id:'dispute-other',reason:'Другое обращение',text:'Другая запись стенда.'};
const outcome=(status:'resolved_refund'|'resolved_paid'):Dispute=>({...fixture,status,resolution:'Решение в пользу '+(status==='resolved_refund'?'ученика':'репетитора')+'. Оплату и возврат согласуйте напрямую.'});
for(const width of [390,1440]){
  test(`Неопределенное решение по спору сверяется без повторной записи на ${width}px`, async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django и синтетические HTTP ответы, без выплат');
    const committed=width===390;
    await page.setViewportSize({width,height:width===390?844:900});await login(page,'admin');
    let record=fixture, writes=0, reads=0, available=false;
    await page.route(api+'/admin/disputes',route=>route.fulfill({json:[{...record,lesson}]}));
    await page.route(api+'/admin/disputes/'+fixture.id+'/resolve',route=>{
      writes++;
      expect(route.request().method()).toBe('POST');
      if(writes===1){expect(route.request().postDataJSON().outcome).toBe('refund');if(committed)record=outcome('resolved_refund');return route.abort('failed');}
      expect(!committed).toBe(true);expect(route.request().postDataJSON().outcome).toBe('pay');record=outcome('resolved_paid');return route.fulfill({json:record});
    });
    await page.route(api+'/disputes/'+fixture.id,route=>{reads++;return route.fulfill(available?{json:record}:{status:503,json:{message:'Временная ошибка проверки'}});});
    await page.goto('/admin/disputes');
    const card=page.locator('.trk-card').filter({hasText:fixture.reason});
    await card.getByRole('button',{name:'Решить в пользу ученика',exact:true}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Подтвердить',exact:true}).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    if(process.env.DISPUTE_STATE_CAPTURE)await page.screenshot({path:process.env.DISPUTE_STATE_CAPTURE+'-unknown-'+width+'.png'});
    await expect(dialog.getByRole('button',{name:'Проверить статус',exact:true})).toBeEnabled();
    await expect(dialog.getByRole('button',{name:'Подтвердить',exact:true})).toHaveCount(0);
    expect(writes).toBe(1);expect(reads).toBe(1);
    await dialog.getByRole('button',{name:'Не сейчас',exact:true}).click();await expect(dialog).toHaveCount(0);
    const check=card.getByRole('button',{name:'Проверить статус',exact:true});
    await expect(check).toBeVisible();await expect(card.getByRole('button',{name:/Решить в пользу/})).toHaveCount(0);
    // Changing the view must not reset an unresolved decision's status.
    await page.getByRole('tab',{name:'Решённые',exact:true}).click();
    await page.getByRole('tab',{name:/Открытые/}).click();
    await expect(check).toBeVisible();
    await check.click();await expect(check).toBeEnabled();
    await expect(card.getByRole('alert')).toBeVisible();expect(reads).toBe(2);expect(writes).toBe(1);
    available=true;await check.click();
    if(!committed){
      const pay=card.getByRole('button',{name:'Решить в пользу репетитора',exact:true});await expect(pay).toBeEnabled();expect(writes).toBe(1);
      await pay.click();await dialog.getByRole('button',{name:'Подтвердить',exact:true}).click();
    }
    await expect(card).toHaveCount(0);expect(writes).toBe(committed?1:2);expect(reads).toBe(3);
    await page.getByRole('tab',{name:'Решённые',exact:true}).click();
    await expect(card.getByText(committed?'В пользу ученика':'В пользу репетитора',{exact:true})).toBeVisible();
    await expect(card.getByRole('button',{name:/Решить в пользу/})).toHaveCount(0);await expectNoHorizontalScroll(page);
  });
  test(`Отказ доступа к спору убирает старые частные сведения на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только синтетические локальные HTTP ответы');
    const denied=width===390?404:403;
    await page.setViewportSize({width,height:width===390?844:900});await login(page,'admin');
    let writes=0,reads=0;
    await page.route(api+'/admin/disputes',route=>route.fulfill({json:[{...fixture,lesson},{...second,lesson:{...lesson,id:'other-lesson'}}]}));
    await page.route(api+'/admin/disputes/'+fixture.id+'/resolve',route=>{writes++;return route.abort('failed');});
    await page.route(api+'/disputes/'+fixture.id,route=>{reads++;return route.fulfill({status:denied,json:{message:'Спор недоступен'}});});
    await page.goto('/admin/disputes');
    const card=page.locator('.trk-card').filter({hasText:fixture.reason});
    await card.getByRole('button',{name:'Решить в пользу ученика',exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();
    await expect.poll(()=>reads).toBe(1);
    await expect(page.getByText('Спор недоступен',{exact:true}).or(page.getByText('У вас больше нет доступа к этим данным.',{exact:true})).or(page.getByRole('dialog').getByRole('alert'))).toBeVisible();
    if(process.env.DISPUTE_STATE_CAPTURE)await page.screenshot({path:process.env.DISPUTE_STATE_CAPTURE+'-denied-'+width+'.png'});
    await expect(page.getByRole('dialog')).toHaveCount(0);await expect(card).toHaveCount(0);
    await expect(page.getByText(fixture.text,{exact:true})).toHaveCount(0);
    if(denied===403){await expect(page.getByText(second.reason,{exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'На главную',exact:true})).toBeVisible();}
    else await expect(page.getByText(second.reason,{exact:true})).toBeVisible();
    expect(writes).toBe(1);await expectNoHorizontalScroll(page);
  });
}

import {expect, test} from '@playwright/test';
import type {AdminCancellation} from '../frontend/src/new-design/api/types';
import {expectNoHorizontalScroll,login} from './helpers';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const regular:AdminCancellation={lessonId:'cancel-synthetic',tutorName:'Преподаватель стенда',studentName:'Ученик стенда',by:'student',cancelledBy:'student',reason:'Синтетическая причина отмены',at:'2026-01-15T15:00:00Z',cancelledAt:'2026-01-15T13:00:00Z',late:true};
for(const width of [390,1440]){
  test(`Закрытый доступ не оставляет частный журнал отмен на ${width}px`, async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическим журналом');
    await page.setViewportSize({width,height:width===390?844:900});await login(page,'admin');
    let status=200, reads=0;
    await page.route(api+'/admin/cancellations',route=>{reads++;return route.fulfill(status===200?{json:[regular]}:{status,json:{message:status===403?'Доступ запрещён':'Временная ошибка'}});});
    await page.goto('/admin/cancellations');
    const card=page.getByRole('article').filter({hasText:regular.studentName});await expect(card).toBeVisible();
    const refresh=page.getByRole('button',{name:'Обновить',exact:true});
    status=503;await refresh.click();await expect(page.getByText('Временная ошибка',{exact:true})).toBeVisible();await expect(card).toBeVisible();
    status=403;await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await expect.poll(()=>reads).toBe(3);
    await expect(page.getByText('У вас больше нет доступа к этим данным.',{exact:true}).or(page.getByText('Доступ запрещён',{exact:true}))).toBeVisible();
    if(process.env.CANCEL_RECOVERY_CAPTURE)await page.screenshot({path:process.env.CANCEL_RECOVERY_CAPTURE+'-denied-'+width+'.png'});
    await expect(card).toHaveCount(0);await expect(page.getByText(regular.reason,{exact:false})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Обновить',exact:true})).toHaveCount(0);
    await expect(page.getByRole('link',{name:'На главную',exact:true})).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
  test(`Историческая отмена не называется отменой до начала на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическим журналом');
    await page.clock.setFixedTime(new Date('2026-12-25T10:00:00Z'));
    await page.setViewportSize({width,height:width===390?844:900});await login(page,'admin');
    const after={...regular,lessonId:'after-start',studentName:'Историческая отмена',at:'2025-01-15T15:00:00Z',cancelledAt:'2025-01-15T15:05:00Z',late:true};
    const exact={...regular,lessonId:'at-start',studentName:'Отмена в момент начала',cancelledAt:regular.at,late:true};
    const early={...regular,lessonId:'early-cancel',studentName:'Заранее отмененный урок',cancelledAt:'2026-01-15T11:00:00Z',late:false};
    await page.route(api+'/admin/cancellations',route=>route.fulfill({json:[regular,after,exact,early]}));
    await page.goto('/admin/cancellations');
    const old=page.getByRole('article').filter({hasText:after.studentName});await expect(old).toBeVisible();
    await old.scrollIntoViewIfNeeded();
    if(process.env.CANCEL_RECOVERY_CAPTURE)await page.screenshot({path:process.env.CANCEL_RECOVERY_CAPTURE+'-timeline-'+width+'.png'});
    await expect(old.getByText('После начала',{exact:true})).toBeVisible();
    await expect(old.getByText(/Урок:.*2025.*18:00/)).toBeVisible();
    await expect(old.getByText(/Отмена:.*2025.*18:05/)).toBeVisible();
    await expect(old.getByText('Менее чем за 4 часа',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('article').filter({hasText:exact.studentName}).getByText('В момент начала',{exact:true})).toBeVisible();
    await expect(page.getByRole('article').filter({hasText:early.studentName}).getByText('За 4 часа или раньше',{exact:true})).toBeVisible();
    await expect(page.getByRole('article').filter({hasText:regular.studentName}).getByText('Менее чем за 4 часа',{exact:true})).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

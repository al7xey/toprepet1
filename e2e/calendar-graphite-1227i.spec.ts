import {expect,test,type Locator,type Page} from '@playwright/test';
import {expectNoHorizontalScroll,login,expectProfileScheduleOpen} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const graphite='rgb(48, 49, 57) 0px 0px 0px 2px inset';
const capture=process.env.CALENDAR_GRAPHITE_CAPTURE;
const shape=async(el:Locator)=>{const box=await el.boundingBox();expect(box).not.toBeNull();return [Math.round(box!.width),Math.round(box!.height)]};
const active=async(el:Locator)=>{
 await expect(el).toHaveCSS('box-shadow',graphite);
 await expect(el).toHaveCSS('outline-style','none');
 await expect(el).toHaveCSS('background-image',/^linear-gradient\(/);
};
const inactive=async(el:Locator)=>{await expect(el).not.toHaveCSS('box-shadow',graphite)};
const hit=async(page:Page,el:Locator)=>{if((page.viewportSize()?.width??1440)<761)await el.tap();else await el.click()};
async function choose(page:Page,root:Locator,options:{multiple?:boolean}={}){
 const tabs=root.getByRole('tablist',{name:'День'}),days=tabs.getByRole('tab');
 const old=days.first(),next=days.nth(1);
 await expect(old).toHaveAttribute('aria-selected','true');await active(old);await inactive(next);
 const dimensions=await shape(next);
 await hit(page,next);await expect(next).toHaveAttribute('aria-selected','true');
 await active(next);await inactive(old);expect(await shape(next)).toEqual(dimensions);
 const times=root.getByRole('tabpanel').getByRole('button');
 await expect(times.first()).toBeVisible();
 const a=times.first(),b=times.nth(1);const before=await shape(a);
 await inactive(a);await hit(page,a);await expect(a).toHaveAttribute('aria-pressed','true');await active(a);
 expect(await shape(a)).toEqual(before);
 if(await b.count()){
  await inactive(b);await hit(page,b);await expect(b).toHaveAttribute('aria-pressed','true');await active(b);
  await expect(a).toHaveAttribute('aria-pressed',options.multiple?'true':'false');if(options.multiple)await active(a);else await inactive(a);
 }
 await expectNoHorizontalScroll(page);
}

test('Каталог: гость выбирает дату и время на анкете, только выбранные имеют графитовый край',async({page},info)=>{
 test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
 await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
 await page.goto('/teachers/ekaterina-morozova/');await expectProfileScheduleOpen(page);
 const root=page.getByRole('region',{name:'Расписание занятий',exact:true});await choose(page,root);
 if(capture)await page.screenshot({path:capture+'-profile-'+info.project.name+'.png',animations:'disabled'});
});
test('Запись: выбранное время сохраняется из анкеты и выбор имеет тот же контур',async({page},info)=>{
 test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
 await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));await login(page,'student');
 await page.goto('/teachers/ekaterina-morozova/');await expectProfileScheduleOpen(page);
 const profile=page.getByRole('region',{name:'Расписание занятий',exact:true});
 const slot=profile.getByRole('tabpanel').getByRole('button').first();await hit(page,slot);
 await page.getByRole('link',{name:'Записаться на урок',exact:true}).click();
 const root=page.getByRole('region',{name:'Когда',exact:true});
 const selected=root.getByRole('tabpanel').getByRole('button',{pressed:true});await expect(selected).toBeVisible();await active(selected);
 const dates=root.getByRole('tablist',{name:'День'});await active(dates.getByRole('tab',{selected:true}));
 await choose(page,root);
 if(capture)await page.screenshot({path:capture+'-booking-'+info.project.name+'.png',animations:'disabled'});
});
test('Отклик: две выбранные часы сохраняют графитовый контур, невыбранные остаются светлыми',async({page},info)=>{
 test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
 await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));await login(page,'tutor');
 await page.goto('/tutor/requests');await page.getByRole('button',{name:'Откликнуться',exact:true}).first().click();
 const modal=page.getByRole('dialog',{name:'Отклик на заявку'});
 await choose(page,modal,{multiple:true});
 await expect(modal.getByRole('button',{name:'Отправить',exact:true})).toBeInViewport();
 if(capture)await page.screenshot({path:capture+'-response-'+info.project.name+'.png',animations:'disabled'});
});
test('Расписание: выбранный день и только он обведен графитом; прошедшие неактивны',async({page},info)=>{
 test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
 await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));await login(page,'tutor');
 await page.goto('/tutor/schedule?view=dates');
 const month=page.locator('.trk-month-grid'),day=month.getByRole('button',{name:/^16 января/});
 const past=month.getByRole('button',{name:/^14 января/}),today=month.getByRole('button',{name:/^15 января/});
 await expect(past).toBeDisabled();await expect(past).toHaveAttribute('aria-pressed','false');await inactive(past);await inactive(today);
 const before=await shape(day);await hit(page,day);await expect(day).toHaveAttribute('aria-pressed','true');await active(day);expect(await shape(day)).toEqual(before);
 await inactive(today);await inactive(past);await expect(month.locator('[aria-pressed=true]')).toHaveCount(1);await expectNoHorizontalScroll(page);
 if(capture)await page.screenshot({path:capture+'-month-'+info.project.name+'.png',animations:'disabled'});
 await page.getByRole('button',{name:'Заменить часы',exact:true}).click();
 await expect(page.getByRole('button',{name:'Заменить часы',exact:true})).toHaveAttribute('aria-pressed','true');
});
test('Предложение времени в переписке: календарь с тем же графитовым краем, без отправки',async({page,baseURL},info)=>{
 const local=/^http:\/\/127\.0\.0\.1:\d+$/;
 test.skip(!local.test(process.env.E2E_API_URL??'')||!local.test(baseURL??''),'Только временный локальный Django, синтетическая переписка');
 const api=process.env.E2E_API_URL!,url=api+'/conversations/c-1/appointment';
 let writes=0;await page.route(url+'**',r=>{if(r.request().method()==='POST')writes++;return r.continue()});
 await login(page,'student');await page.goto('/me/chats/c-1');
 await page.getByRole('button',{name:'Предложить время',exact:true}).click();
 const root=page.getByRole('dialog',{name:'Время занятия'});await choose(page,root);
 if(capture)await page.screenshot({path:capture+'-chat-'+info.project.name+'.png',animations:'disabled'});
 await root.getByRole('button',{name:'Закрыть',exact:true}).click();await expect(root).toHaveCount(0);expect(writes).toBe(0);
});

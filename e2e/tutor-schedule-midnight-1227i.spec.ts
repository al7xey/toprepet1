import {expect,test} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
for(const endOfMonth of [false,true])test('Переход через '+(endOfMonth?'конец месяца':'полночь')+': прошедшая дата недоступна, черновик не отправляется',async({page})=>{
 const origin=endOfMonth?'2029-01-31T20:59:20Z':'2029-01-15T20:59:20Z';
 await page.clock.install({time:new Date(origin)});await login(page,'tutor');await page.goto('/tutor/schedule?view=dates');
 const day=page.locator('.trk-month-day.today'),month=page.locator('.trk-month-grid');
 await expect(day).toBeVisible();const key=(await day.getAttribute('data-choice'))!;
 await day.click();
 await page.getByRole('button',{name:'Выходной',exact:true}).click();
 const save=page.getByRole('button',{name:'Сохранить',exact:true});await expect(save).toBeEnabled();
 const data=await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).exceptions);
 await page.clock.fastForward(80000);
 await expect(page.getByText('Дата уже прошла. Изменения не сохранены. Выберите другую дату.',{exact:true})).toBeVisible();
 await expect(save).toBeDisabled();await expect(month.locator('[aria-pressed=true]')).toHaveCount(0);
 const old=month.locator('[data-choice="'+key+'"]');
 if(endOfMonth){await expect(page.locator('.trk-month-title')).toHaveText('Февраль 2029');await expect(old).toHaveCount(0);}
 else {await expect(old).toBeDisabled();await expect(old).toHaveAttribute('aria-pressed','false');}
 const next=month.locator('.today');await expect(next).toBeEnabled();await next.click();await expect(next).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).exceptions)).toEqual(data);
 await expectNoHorizontalScroll(page);
});

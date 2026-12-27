import {expect,test} from '@playwright/test';
import {login} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
for(const compatible of [true,false]){
 test(`Строгий отклик: ${compatible?'доступна ровно нужная длительность':'невозможный отклик не предлагает ложную отправку'}`,async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  await login(page,'tutor');
  await page.evaluate(compatible=>{
    const key='toprepet-mock-v5';const state=JSON.parse(localStorage.getItem(key)!);
    const tutor=state.users.find((u:{id:string})=>u.id===state.sessionUserId);
    state.profiles[tutor.tutorId].durations=compatible?[45,60]:[60];
    const request=state.requests.find((row:{id:string})=>row.id==='r-2');
    request.strictBudget=true;request.budgetMax=1000;request.budgetDurationMin=45;
    state.responses=state.responses.filter((row:{requestId:string;tutorId:string})=>!(row.requestId==='r-2'&&row.tutorId===tutor.tutorId));
    localStorage.setItem(key,JSON.stringify(state));
  },compatible);
  await page.goto('/tutor/requests/r-2');
  const dialog=page.getByRole('dialog',{name:'Отклик на заявку'});
  await expect(dialog).toBeVisible();
  if(process.env.UX_EVIDENCE)await page.screenshot({path:process.env.UX_EVIDENCE+'/strict-'+compatible+'-'+test.info().project.name+'.png'});
  const submit=dialog.getByRole('button',{name:'Отправить',exact:true});
  const getResponses=()=>page.evaluate(()=>{
    const state=JSON.parse(localStorage.getItem('toprepet-mock-v5')!);
    const user=state.users.find((u:{id:string})=>u.id===state.sessionUserId);
    return state.responses.filter((r:{requestId:string;tutorId:string})=>r.requestId==='r-2'&&r.tutorId===user.tutorId);
  });
  const price=dialog.getByRole('spinbutton',{name:'Ваша цена за урок, ₽'});
  if(!compatible){
    await expect(dialog.getByText('В вашей анкете нет уроков по 45 мин. Измените длительность в анкете, чтобы откликнуться.',{exact:true})).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(price).toHaveCount(0);
    expect(await getResponses()).toHaveLength(0);
    await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
    await expect(dialog).toHaveCount(0);
    return;
  }
  await expect(dialog.getByRole('button',{name:'60 мин',exact:true})).toHaveCount(0);
  await expect(dialog.locator('.p-tutor-response-price .trk-label-row .p-response-duration')).toHaveText('45 мин');
  await price.fill('1100');
  await dialog.getByLabel('Сообщение ученику').fill('Помогу разобраться с разговорной практикой.');
  await submit.click();
  await expect(dialog.getByText('Предложите цену в пределах бюджета',{exact:true})).toBeVisible();
  expect(await getResponses()).toHaveLength(0);
  await price.fill('950');
  await submit.click();
  await expect.poll(getResponses).toEqual([expect.objectContaining({durationMin:45,price:950})]);
  await expect(dialog).toHaveCount(0);
 });
}

import {expect,test} from '@playwright/test';
import {login} from './helpers';
for(const width of [390,1440])test('Ответ преподавателя идет после сути обращения, до истории статусов '+width,async({page,baseURL})=>{
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(Boolean(process.env.E2E_API_URL)||!local.test(baseURL??''),'Только локальный демостенд');
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());await page.setViewportSize({width,height:width===390?844:900});await login(page,'tutor');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    s.disputes.push({id:'qa-reply-priority',lessonId:'l-1',reason:'Вопрос по занятию',text:'Занятие не состоялось в назначенное время. Мы не смогли подключиться, хотим уточнить следующий шаг.',status:'open',createdAt:'2026-12-19T10:00:00Z',tutorReply:null,resolution:null});localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/tutor/disputes/qa-reply-priority');
  const reason=page.getByRole('heading',{name:'Вопрос по занятию'}),input=page.getByRole('textbox',{name:'Ваш ответ'}),timeline=page.getByRole('region',{name:'Что дальше'});
  await expect(reason).toBeVisible();await expect(input).toBeVisible();await expect(timeline).toBeVisible();
  if(process.env.DISPUTE_PRIORITY_CAPTURE)await page.screenshot({path:process.env.DISPUTE_PRIORITY_CAPTURE+'-'+width+'.png'});
  const order=await input.evaluate(el=>Boolean(document.querySelector('[aria-labelledby]')&&el.compareDocumentPosition(Array.from(document.querySelectorAll('h2')).find(h=>h.textContent==='Что дальше')!)&Node.DOCUMENT_POSITION_FOLLOWING));
  expect(order).toBe(true);
  expect((await input.boundingBox())!.y).toBeLessThan((await timeline.boundingBox())!.y);
  await expect(input).toHaveAccessibleDescription(/Ответ увидят ученик и поддержка/);
  await input.fill('Согласуем время и проверим подключение.');await page.getByRole('button',{name:'Отправить ответ'}).click();
  await expect(page.getByRole('heading',{name:'Ответ репетитора',exact:true})).toBeVisible();
  await expect(page.getByText('Согласуем время и проверим подключение.',{exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Что дальше'}).getByRole('heading',{name:'Вы ответили'})).toBeVisible();
  await expect(input).toHaveCount(0);
});

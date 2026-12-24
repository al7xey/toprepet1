import { randomBytes, randomUUID } from 'node:crypto';
import { expect,test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

for(const maximum of [1000,10000])test(`a student publishes the selected price ${maximum} for the selected lesson duration`,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(api??'') || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'') || !process.env.E2E_REQUEST_DURATION,'Isolated local Django only');
  const headers={Origin:baseURL!};
  expect((await page.request.post(api+'/auth/signup',{headers,data:{email:randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url'),name:'Ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  expect((await page.request.post(api+'/me/onboarding',{headers,data:{forWhom:'Для себя',subjects:['Физика'],goal:'Экзамен'}})).ok()).toBe(true);
  await page.goto('/me/requests/new');
  await page.getByRole('button',{name:'Физика',exact:true}).click();
  await page.getByRole('button',{name:'10–11 класс',exact:true}).click();
  await page.getByRole('spinbutton',{name:'До, ₽'}).fill(String(maximum));
  await page.getByRole('button',{name:/Строго до/}).click();
  await page.getByLabel('Описание задачи').fill('Научиться решать задачи на движение');
  const publish=page.getByRole('button',{name:/Опубликовать/});
  await publish.click();
  await expect(page.getByText('Выберите длительность для строгого бюджета',{exact:true})).toBeVisible();
  await page.getByLabel('Длительность урока для бюджета').selectOption('45');
  const posted=page.waitForResponse(r=>r.request().method()==='POST' && r.url()===api+'/requests');
  await publish.click();
  const response=await posted;
  expect(response.status()).toBe(201);
  const data=await response.json();
  expect([data.strictBudget,data.budgetDurationMin,data.budgetMax]).toEqual([true,45,maximum]);
  await page.goto('/me/requests/'+data.id);
  await expect(page.locator('.trk-request-budget')).toContainText(new RegExp('строго до '+(maximum===1000?'1':'10')+'\\s000\\s₽ за 45 мин'));
});

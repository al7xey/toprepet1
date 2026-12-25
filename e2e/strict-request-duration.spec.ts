import { randomBytes, randomUUID } from 'node:crypto';
import { expect,test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});

for(const maximum of [1000,10000])test(`a student publishes the selected price ${maximum} for the selected lesson duration`,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(api??'') || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'') || !process.env.E2E_REQUEST_DURATION,'Isolated local Django only');
  const headers={Origin:baseURL!};
  expect((await page.request.post(api+'/auth/signup',{headers,data:{email:randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url'),name:'Ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  expect((await page.request.post(api+'/me/onboarding',{headers,data:{forWhom:'Для себя',subjects:['Физика'],goal:'Экзамен'}})).ok()).toBe(true);
  await page.goto('/me/requests/new');
  const who = page.getByRole('heading',{name:'Кто будет заниматься',exact:true});
  const purpose = page.getByRole('heading',{name:'Цель',exact:true});
  const schedule = page.getByRole('heading',{name:/Удобное время/});
  const budget = page.getByRole('heading',{name:'Бюджет за урок, ₽',exact:true});
  await expect(who).toBeVisible();
  const cards = await Promise.all([who,purpose,schedule,budget].map(h=>h.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " trk-card ")][1]').boundingBox()));
  const [w,p,t,b] = cards;
  expect(w && p && t && b).toBeTruthy();
  if ((page.viewportSize()?.width??390)>=1200) {
    expect(Math.abs(w!.x-p!.x)).toBeLessThan(2);
    expect(Math.abs(w!.width-p!.width)).toBeLessThan(2);
    expect(w!.width).toBeGreaterThan(t!.width*1.8);
    expect(Math.abs(t!.y-b!.y)).toBeLessThan(2);
    expect(t!.x).toBeLessThan(b!.x);
    for(const [a,c] of [[w!,p!],[p!,t!]]) {
      expect(c.y-a.y-a.height).toBeGreaterThanOrEqual(0);
      expect(c.y-a.y-a.height).toBeLessThan(36);
    }
  } else if ((page.viewportSize()?.width??390)<=390) {
    for(let i=1;i<cards.length;i++)expect(cards[i]!.y).toBeGreaterThanOrEqual(cards[i-1]!.y+cards[i-1]!.height-1);
  }
  if(process.env.E2E_REQUEST_EVIDENCE && maximum===1000) await page.screenshot({path:process.env.E2E_REQUEST_EVIDENCE+'/request-after-'+page.viewportSize()?.width+'.png',fullPage:true});
  await page.getByRole('button',{name:'Физика',exact:true}).click();
  if(maximum===1000){
    await page.getByRole('button',{name:'Опубликовать',exact:true}).click();
    await expect(page.getByText('Укажите, кто будет заниматься',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Дошкольник',exact:true})).toBeFocused();
    await expect(page.getByRole('button',{name:'Физика',exact:true})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button',{name:'Взрослый',exact:true}).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button',{name:'Подтянуть школьную программу',exact:true})).toBeFocused();
  }
  await page.getByRole('button',{name:'10–11 класс',exact:true}).click();
  await page.getByRole('spinbutton',{name:'До, ₽'}).fill(String(maximum));
  await page.getByRole('button',{name:/Строго до/}).click();
  await page.getByLabel('Описание задачи').fill('Научиться решать задачи на движение');
  const publish=page.getByRole('button',{name:/Опубликовать/});
  if(maximum===1000){
    await page.getByLabel('Длительность урока для бюджета').selectOption('45');
    const from=page.getByRole('spinbutton',{name:'От, ₽'});
    await from.fill('1500');
    await publish.click();
    await expect(from).toBeFocused();
    await expect(from).toHaveAccessibleDescription(/Нижняя граница не должна превышать верхнюю/);
    await from.fill('0');
    await page.reload();
    await expect(page.getByLabel('Описание задачи')).toHaveValue('Научиться решать задачи на движение');
    await expect(page.getByRole('button',{name:'10–11 класс',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('spinbutton',{name:'До, ₽'})).toHaveValue('1000');
    await expect(page.getByLabel('Длительность урока для бюджета')).toHaveValue('45');
    await page.getByLabel('Длительность урока для бюджета').selectOption('');
  }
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

import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

test('Плюс: после 200 успешных ответов можно отправить обычный вопрос из чата', async ({page,baseURL}) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(process.env.E2E_PERSONAL_USE_FIXTURE !== '1' || !local.test(baseURL ?? '') || !local.test(api ?? ''), 'Disposable local provider stub only');
  test.setTimeout(90000);
  const headers = {Origin:baseURL!};
  const post = (url:string,data:unknown) => page.request.post(api+url,{headers,data});
  expect((await post('/auth/signup',{email:randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url'),role:'student',name:'Ученик',termsVersion:SIGNUP_TERMS_VERSION})).status()).toBe(201);
  expect((await post('/me/practice',{action:'trial',revision:0})).status()).toBe(200);
  const room = (await (await post('/assistant/threads',{})).json()).thread.id;
  for (let i=0;i<200;i++) {
    const response = await post('/assistant/threads/'+room+'/messages',{text:'Подготовка: сложение дробей'});
    expect(response.status()).toBe(200);
    expect((await response.json()).messages[1].text).toContain('Локальная проверка');
  }
  await page.goto('/me/chats/assistant');
  const box = page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'});
  await box.fill('Как разделить дроби?');
  const [answer] = await Promise.all([page.waitForResponse(r => r.request().method()==='POST' && /\/assistant\/threads\/[^/]+\/messages$/.test(r.url())),page.getByRole('button',{name:'Отправить',exact:true}).click()]);
  expect(answer.status()).toBe(200);
  await expect(page.locator('.as-thread')).toContainText('Локальная проверка: Как разделить дроби?');
});

import {randomUUID,randomBytes} from 'node:crypto';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { expandAssistantOverview } from './assistant-entry-helper';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(process.env.E2E_ASSISTANT_FIXTURE !== '1' || !loopback.test(api ?? '') ||
  !loopback.test(process.env.E2E_BASE_URL ?? ''), 'Только временный Django и локальный транспорт модели');
test.use({ launchOptions: { args: ['--disable-webgl', '--disable-gpu'] } });
test.beforeEach(async ({ context, baseURL }) => {
  const local = [baseURL, api];
  await context.route('**/*', route =>
    local.includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
});

async function capture(page: Page, state: string) {
  const dir = process.env.E2E_ASSISTANT_QA_SHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, state + '.png') });
}

async function enter(page: Page) {
  await page.goto('/');
  const burger=page.getByRole('button',{name:'Открыть меню',exact:true});
  const direct=page.locator('header').getByRole('link',{name:'ИИ-помощник',exact:true});
  await expect(burger.or(direct).filter({visible:true}).first()).toBeVisible();
  if(await burger.isVisible()){
    await burger.click();await page.getByRole('dialog').getByRole('link',{name:'ИИ-помощник',exact:true}).click();
  }else await page.locator('header').getByRole('link',{name:'ИИ-помощник',exact:true}).filter({visible:true}).first().click();
}

const accounts=new Map<string,{email:string;password:string}>();
async function login(page:Page,slot:string){
  const origin=process.env.E2E_BASE_URL!;
  let account=accounts.get(slot);
  if(!account){
    account={email:randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url')};
    const data={...account,name:'Учебный ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION};
    expect((await page.request.post(api+'/auth/signup',{headers:{Origin:origin},data})).status()).toBe(201);
    const proof=await page.request.get(api+'/_test/email-token',{params:{email:account.email,kind:'verify'}});
    expect(proof.status()).toBe(200);
    expect((await page.request.post(api+'/auth/verify',{headers:{Origin:origin},data:{token:(await proof.json()).token}})).ok()).toBe(true);
    expect((await page.request.post(api+'/auth/logout',{headers:{Origin:origin},data:{}})).ok()).toBe(true);
    accounts.set(slot,account);
  }
  await page.goto('/login?next=/me/chats/assistant');
  const card = page.locator('.trk-auth-card');
  await card.getByLabel('Почта', { exact: true }).fill(account.email);
  await card.getByLabel('Пароль', { exact: true }).fill(account.password);
  await card.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/assistant/');
  await expandAssistantOverview(page);
}

test('Гость: ошибка настоящего Django → повтор → локальная история без повторной отправки', async ({ page }) => {
  await enter(page);
  const question = 'Повтор: сколько будет семь плюс два? ' + randomUUID();
  const ask = page.getByRole('textbox', { name: 'Сообщение помощнику' });
  await ask.fill(question);
  const response = () => page.waitForResponse(r => r.url() === api + '/assistant/guest/messages' && r.request().method() === 'POST');
  const [unavailable] = await Promise.all([response(), page.getByRole('button', { name: 'Отправить сообщение' }).click()]);
  expect(unavailable.status()).toBe(503);
  await expect(page.getByRole('alert')).toContainText('Не удалось получить ответ');
  await expect(page.locator('.guest-message.assistant')).toHaveCount(0);
  await capture(page, 'guest-after-outage');
  const [recovered] = await Promise.all([response(), page.getByRole('button', { name: 'Повторить', exact: true }).click()]);
  expect(recovered.status()).toBe(200);
  expect(await recovered.json()).toMatchObject({ text: 'Ответ стенда: ' + question, source: 'gigachat' });
  await expect(page.getByRole('log')).toContainText('Ответ стенда: ' + question);
  await expect(page.getByRole('link',{name:'Найти преподавателя'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Объясни иначе'})).toBeVisible();
  expect(recovered.request().postDataJSON().history).toEqual([]);
  let writes = 0;
  page.on('request', r => { if (r.url() === api + '/assistant/guest/messages' && r.method() === 'POST') writes++; });
  await page.reload();
  await expect(page.locator('.guest-message.assistant')).toHaveCount(1);
  await expect(page.getByRole('log')).toContainText('Ответ стенда: ' + question);
  expect(writes).toBe(0);
  await capture(page, 'guest-after-retry');
  expect((await page.request.get(api + '/assistant/threads')).status()).toBe(401);
});

test('Ученик: восстановление после сбоя, серверная история и разделение трёх сеансов', async ({ page, context }) => {
  // Start with a completed guest turn: entering a student account must not import it.
  await enter(page);
  const guest = 'Вопрос только гостя о дробях';
  await page.getByRole('textbox', { name: 'Сообщение помощнику' }).fill(guest);
  await page.getByRole('button', { name: 'Отправить сообщение' }).click();
  await expect(page.getByRole('log')).toContainText('Ответ стенда: ' + guest);

  // Isolated fixture users: no external account, inbox or provider.
  await login(page, 'actor-0');
  const box = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  const button = page.getByRole('button', { name: 'Отправить', exact: true });
  const question = 'Повтор: объясни сложение дробей. ' + randomUUID();
  const send = async () => {
    await box.fill(question);
    const [r] = await Promise.all([page.waitForResponse(r => r.url().startsWith(api + '/assistant/threads/') &&
      r.url().endsWith('/messages') && r.request().method() === 'POST'), button.click()]);
    expect(r.status()).toBe(200);
    return { data: await r.json(), url: r.url().slice(0, -'/messages'.length) };
  };
  await expect(page.locator('.as-thread')).not.toContainText(guest);
  const first = await send();
  expect(first.data.messages[1].source).toBe('rules');
  await expect(page.locator('.as-thread')).toContainText('не получается связаться с нейросетью');
  await capture(page, 'student-after-outage');
  const second = await send();
  expect(second.url).toBe(first.url);
  expect(second.data.messages[1].source).toBe('gigachat');
  const answer = 'Ответ стенда: ' + question;
  await expect(page.locator('.as-thread')).toContainText(answer);
  await page.reload();
  await expect(page.locator('.as-thread')).toContainText(answer);
  await expect(page.locator('.as-thread')).toContainText(question);
  const threadsAfterReload = await (await page.request.get(api + '/assistant/threads')).json();
  expect(threadsAfterReload).toHaveLength(1);
  await capture(page, 'student-after-retry');
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  await expect(page.getByRole('heading', { name: 'История ИИ-помощника' })).toBeVisible();
  const saved = await (await page.request.get(second.url)).json();
  expect(saved.messages.filter((m: { text: string }) => m.text === answer)).toHaveLength(1);
  expect(saved.messages.map((m: { text: string }) => m.text)).not.toContain(guest);
  await context.clearCookies();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await login(page, 'actor-0');
  await expect(page.locator('.as-thread')).toContainText(answer);
  await context.clearCookies();
  await login(page, 'actor-1');
  await expect(page.locator('.as-thread')).toContainText(/С чего начн[её]м\?/u);
  const fresh = await (await page.request.get(api + '/assistant/threads')).json();
  expect(fresh).toEqual([]);
  await expect(page.locator('.as-thread')).not.toContainText(question);
  expect((await page.request.get(second.url)).status()).toBe(404);
});

test('Тема отдельно от переписки, отказ от репетитора не останавливает самостоятельную помощь',async({page,context},info)=>{
  // Real Django with a loopback fake provider. No dialogue is copied to the topic list.
  await login(page,'private-topics-'+info.project.name);
  const form=page.locator('.as-topics');
  await form.locator('summary').click();
  await form.getByRole('textbox',{name:'Название темы'}).fill('Теорема Виета');
  await form.getByRole('button',{name:'Сохранить тему'}).click();
  await expect(form.getByRole('button',{name:'Теорема Виета',exact:true})).toBeVisible();
  const rows=await (await page.request.get(api+'/assistant/study-topics')).json();
  expect(rows).toEqual([{id:expect.any(String),title:'Теорема Виета'}]);
  const box=page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'});
  await form.getByRole('button',{name:'Теорема Виета',exact:true}).click();await expect(box).toHaveValue('Теорема Виета');
  await form.locator('summary').click();
  let lastUrl='';
  async function send(question:string){
    await box.fill(question);
    const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST' && /\/assistant\/threads\/[^/]+\/messages$/.test(r.url())),page.getByRole('button',{name:'Отправить',exact:true}).click()]);
    expect(response.status()).toBe(200);lastUrl=response.url();await expect(page.locator('.as-thread .tg-text').last()).toContainText(question);
  }
  await send('Как найти сумму корней?');await expect(page.getByRole('button',{name:'Не понял',exact:true})).toHaveCount(0);
  await send('Как проверить сумму корней?');await expect(page.getByRole('link',{name:'Найти преподавателя'})).toHaveCount(0);
  await page.getByRole('button',{name:'Не понял',exact:true}).click();
  await expect(page.getByRole('link',{name:'Составить заявку'})).toBeVisible();
  await page.getByRole('button',{name:'Продолжить без преподавателя'}).click();
  await expect(page.getByRole('link',{name:'Найти преподавателя'})).toHaveCount(0);
  const originalThreadUrl=lastUrl;
  await page.reload();await expect(box).toBeEditable();await expect(page.locator('.as-thread')).toContainText('Как проверить сумму корней?');
  await send('Покажи ещё пример.');expect(lastUrl).toBe(originalThreadUrl);
  await expect(page.getByRole('button',{name:'Не понял',exact:true})).toHaveCount(0);
  const thread=await (await page.request.get(lastUrl.replace(/\/messages$/,''))).json();
  expect(thread.thread.humanHelp).toBe('declined');
  expect(await (await page.request.get(api+'/me/requests')).json()).toEqual([]);
  await form.locator('summary').click();await form.getByRole('button',{name:'Удалить тему: Теорема Виета'}).click();
  await expect(form.getByRole('button',{name:'Теорема Виета',exact:true})).toHaveCount(0);
  await context.clearCookies();expect((await page.request.get(api+'/assistant/study-topics')).status()).toBe(401);
});

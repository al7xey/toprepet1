import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';
import { bookingDayLabel, bookingTimeLabel } from '../frontend/src/new-design/lib/format';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

test.use({ timezoneId: 'UTC' });

async function freshStudent(page:Page,baseURL:string|undefined){
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(Boolean(api)&&(!local.test(api??'')||!local.test(baseURL??'')),'Только локальный Django');
  if(!api){await login(page,'student');return '';}
  const marker=randomUUID().replace(/[0-9]/g,d=>'ghijklmnop'[Number(d)]);
  const email=randomUUID()+'@example.invalid', password=randomBytes(32).toString('base64url'),headers={Origin:baseURL!};
  expect((await page.request.post(api+'/auth/signup',{headers,data:{email,password,name:'Проверочный ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  expect((await page.request.post(api+'/me/onboarding',{headers,data:{forWhom:'Для себя',subjects:['Английский язык'],goal:'Экзамен'}})).status()).toBe(200);
  await page.context().clearCookies();
  await login(page,email,password);
  return ' Проверка '+marker+'.';
}
async function freshPreviewTutor(page: Page, moderator: APIRequestContext, api: string, origin: string) {
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  if (!local.test(api) || !local.test(origin) || !process.env.E2E_CONTACT_TEST_DIR || !process.env.E2E_REVIEW_MODERATOR) {
    throw new Error('Для нового преподавателя нужен изолированный стенд модерации и доставки кодов');
  }
  const headers={Origin:origin};
  const email=randomUUID()+'@example.invalid', password=randomBytes(32).toString('base64url');
  expect((await page.request.post(api+'/auth/signup',{headers,data:{email,password,role:'tutor',name:'Проверочный преподаватель',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a058AAAAASUVORK5CYII=','base64');
  const photo=await page.request.post(api+'/tutor/photo',{headers,multipart:{file:{name:'sample.png',mimeType:'image/png',buffer:png}}});
  expect(photo.ok()).toBe(true);
  expect((await page.request.patch(api+'/tutor/profile',{headers,data:{photo:(await photo.json()).url,subjects:['Английский язык'],about:'Разберём задачи и подготовимся к экзамену.',price:1500,durations:[60],lessonFormat:'online'}})).ok()).toBe(true);
  const days=Array.from({length:7},(_,i)=>({weekday:i+1,intervals:[{from:'09:00',to:'21:00'}]}));
  expect((await page.request.put(api+'/tutor/schedule',{headers,data:{days}})).ok()).toBe(true);
  // A new tutor cannot submit with neither contact verified. Only the local
  // operator command delivers codes; the browser API never exposes them.
  expect((await page.request.post(api+'/tutor/profile/submit',{headers})).status()).toBe(403);
  for (const channel of ['email','phone']) {
    const issued=await page.request.post(api+'/tutor/profile/contacts',{headers,data:{action:'issue',channel,...(channel==='phone'?{phone:'+12025550155'}:{})}});
    expect(issued.ok()).toBe(true);
    const challenge=(await issued.json()).challenge;
    expect(challenge).toBeTruthy();
    const env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3'};
    const code=execFileSync(process.env.E2E_JOURNEY_PYTHON??path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'preview_contact_code',challenge],{cwd:process.env.E2E_CONTACT_TEST_DIR,env,encoding:'utf8'}).trim();
    const verified=await page.request.post(api+'/tutor/profile/contacts',{headers,data:{action:'verify',channel,challenge,code}});
    expect(verified.ok()).toBe(true);
    expect((await verified.json())[channel]).toBe(true);
  }
  const submitted=await page.request.post(api+'/tutor/profile/submit',{headers});
  expect(submitted.ok()).toBe(true);
  const profile=await submitted.json();
  expect(profile.status).toBe('review');
  const slug:string=profile.slug;
  expect(slug).toBeTruthy();
  expect((await moderator.get(api+'/tutors/'+slug)).status()).toBe(404);
  expect((await moderator.post(api+'/auth/login',{headers,data:{email:'moderator@example.invalid',password:process.env.E2E_REVIEW_MODERATOR}})).ok()).toBe(true);
  expect((await moderator.post(api+'/admin/profiles/'+slug,{headers,data:{approve:true}})).ok()).toBe(true);
  const published=await page.request.get(api+'/tutors/'+slug);
  expect(published.ok()).toBe(true);
  expect((await published.json()).durations).toEqual([60]);
  await page.context().clearCookies();
  await login(page,email,password);
  return {email,password,slug};
}

test('каталог → написать без заявки и без слота → репетитор видит сообщение', async ({ page,baseURL }) => {
  const marker=await freshStudent(page,baseURL);
  const api=process.env.E2E_API_URL;
  if(api){expect(await localGet(page,api,'/me/requests')).toEqual([]);expect(await localGet(page,api,'/me/lessons?scope=upcoming')).toEqual([]);}
  await page.goto('/teachers');
  await page.getByRole('searchbox').fill('Морозова');
  await page.getByRole('searchbox').press('Enter');
  await page.locator('a.tc[href$="/ekaterina-morozova/"]').click();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Написать', exact: true }).click();
  await expect(page.getByLabel('Сообщение', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const text = 'Подскажите, готовите к устной части ОГЭ?'+marker;
  await page.getByLabel('Сообщение', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.locator('.tg-thread').getByText(text,{exact:true})).toBeVisible();
  if(api){expect(await localGet(page,api,'/me/requests')).toEqual([]);expect(await localGet(page,api,'/me/lessons?scope=upcoming')).toEqual([]);}
  await page.context().clearCookies();
  await logout(page);
  await login(page, 'tutor');
  await page.goto('/tutor/chats');
  await page.locator('.tg-row').filter({ hasText: text }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
});

async function localGet(page: Page, api: string, path: string) {
  const response = await page.request.get(api + path);
  expect(response.status(), path).toBe(200);
  return response.json();
}

test('заявка ученика → отклик репетитора → принять и написать без записи', async ({ page, request, isMobile, baseURL }, info) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(Boolean(api) && (!local.test(api ?? '') || !local.test(baseURL ?? '')), 'Реальный API разрешён только на локальном стенде');
  // A fresh user per HTTP run, not a seeded account shared by two mobile
  // viewports (or by a retry). Keep the no-existing-chat assertion meaningful.
  const run = api ? randomUUID() : null;
  const student = run ? `request-${run}@example.invalid` : 'student';
  const password = run ? randomBytes(32).toString('base64url') : undefined;
  const loginStudent = () => login(page, student, password);
  // Keep the unique test text free of numerical sequences that resemble contact details.
  const marker = run?.replace(/[0-9]/g, (digit) => 'ghijklmnop'[Number(digit)]);
  const suffix = (isMobile ? ' Готовлюсь с телефона.' : ' Готовлюсь с компьютера.') + (marker ? ` Проверка ${marker}.` : '');
  const description = 'Нужна подготовка к ОГЭ: разобрать темы, которые не получаются, и решать варианты.' + suffix
    + (isMobile ? ' Особенно сложны задания на аудирование. Хочу научиться выделять главную мысль и успевать проверять ответы до конца занятия.' : '');
  const text = 'Расскажите, как проходит диагностика?' + suffix;
  const proposal = 'Здравствуйте! Подготовлю к ОГЭ по шагам, начнём с диагностики.';
  let tutorId = 'ekaterina-morozova';
  let tutorEmail = 'tutor', tutorPassword: string|undefined;
  const loginTutor=()=>login(page,tutorEmail,tutorPassword);
  const writes: string[] = [];
  if (api && baseURL) {
    await page.route('**/*', (route) =>
      [baseURL, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
    );
    const headers = { Origin: baseURL };
    const signup = await page.request.post(api + '/auth/signup', { headers, data: {
      termsVersion: SIGNUP_TERMS_VERSION, email: student, password, name: 'Проверочный ученик', role: 'student',
    } });
    expect(signup.status()).toBe(201);
    const onboarding = await page.request.post(api + '/me/onboarding', { headers, data: {
      forWhom: 'Для себя', subjects: ['Английский язык'], goal: 'Экзамен',
    } });
    expect(onboarding.status()).toBe(200);
    await page.context().clearCookies();
    page.on('request', (request) => {
      if (request.url().startsWith(api + '/') && request.method() !== 'GET') {
        writes.push(new URL(request.url()).pathname);
      }
    });
  }
  // Replay the CI case: on Saturday morning in Moscow only one free slot remains after the two-hour lead time.
  // Leave the actual Django path on real time so the server validates real availability.
  if (!api) await page.clock.setFixedTime(new Date('2026-12-12T09:29:00+03:00'));
  await loginStudent();
  await page.goto('/');
  const main = page.getByRole('main');
  const quickAction = main.getByRole('region', { name: 'Быстрые действия' })
    .getByRole('link', { name: /^Создать заявку/ });
  const detailedAction = main.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Репетиторы откликнутся сами' }) })
    .getByRole('link', { name: 'Создать заявку', exact: true });
  await expect(quickAction).toHaveAttribute('href', '/me/requests/new');
  await expect(detailedAction).toHaveAttribute('href', '/me/requests/new');
  await quickAction.click();
  await expect(page).toHaveURL(/\/me\/requests\/new$/);
  await page.getByRole('button', { name: 'Английский язык', exact: true }).click();
  await page.getByRole('button', { name: '5–9 класс', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовка к ОГЭ или ЕГЭ' }).click();
  await expect(page.getByRole('heading', { name: 'Бюджет за урок, ₽' })).toBeVisible();
  await page.getByRole('button', { name: 'Будни вечером' }).click();
  await page.getByLabel('От, ₽', { exact: true }).fill('1200');
  await expect(page.getByText('Правый край — без лимита. Точный предел — в поле.',{exact:true})).toBeVisible();
  const tooLongDescription = 'а'.repeat(3001);
  await page.getByLabel('Описание задачи').fill(tooLongDescription);
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  await expect(page.getByText('Сократите описание до 3000 символов')).toBeVisible();
  await expect(page.getByLabel('Описание задачи')).toHaveValue(tooLongDescription);
  await page.getByLabel('Описание задачи').fill(description);
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  // The confirmation overlay precedes navigation. Wait for the loaded detail, not just a URL change.
  await expect(page.getByRole('heading', { name: 'Ваша заявка', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
  const requestUrl = page.url();
  const requestId = new URL(requestUrl).pathname.split('/').pop();
  await expect(page.getByText('Откликов пока нет')).toBeVisible();
  await page.context().clearCookies();
  await logout(page);

  if(api && baseURL && process.env.E2E_CONTACT_TEST_DIR){
    const fixture=await freshPreviewTutor(page,request,api,baseURL);
    tutorId=fixture.slug;tutorEmail=fixture.email;tutorPassword=fixture.password;
  }else await loginTutor();
  await page.goto('/tutor/requests');
  if(api){
    const placement=await localGet(page,api,'/tutor/placement');
    if(process.env.E2E_CONTACT_TEST_DIR)expect(placement.pro?.tier).toBe('free');
    if(placement.pro?.tier==='free'){
      await expect(page.getByRole('article').filter({hasText:description}).getByRole('button',{name:'Откликнуться',exact:true})).toBeDisabled();
      await page.getByRole('link',{name:'Перейти к Pro'}).click();
      await expect(page).toHaveURL(/\/account\/subscription\?product=pro&from=requests$/);
      const trial=page.getByRole('button',{name:'Попробовать 30 дней'});
      await expect(trial.or(page.getByText(/Пробный доступ до/))).toBeVisible();
      if(await trial.isVisible())await trial.click();
      await expect.poll(async()=> (await localGet(page,api,'/tutor/placement')).pro.tier).not.toBe('free');
      await page.getByRole('link',{name:'К заявкам',exact:true}).click();
      await expect(page).toHaveURL(/\/tutor\/requests$/);
    }
  }
  await page.getByRole('article').filter({ has: page.getByText(description, { exact: true }) })
    .getByRole('button', { name: 'Откликнуться', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Бюджет ученика за урок: от 1 200 ₽', { exact: true })).toBeVisible();
  const proof = process.env.TOPREPET_RESPONSE_PROOF;
  if (proof) await page.screenshot({ path: `${proof}-${info.project.name}.png`, animations: 'disabled' });
  if (description.length > 180) {
    const showTask = dialog.getByRole('button', { name: 'Задача ученика', exact: true });
    await expect(showTask).toHaveAttribute('aria-expanded', 'false');
    await showTask.click();
    if (proof) await page.screenshot({ path: `${proof}-${info.project.name}-expanded.png`, animations: 'disabled' });
  }
  await expect(dialog.getByText(description, { exact: true })).toBeVisible();
  await expect(dialog.getByText('(необязательно)', { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await dialog.getByLabel('Ваша цена за урок, ₽').fill('1700');
  const tooLongResponse = 'я'.repeat(2001);
  await dialog.getByLabel('Сообщение ученику').fill(tooLongResponse);
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(dialog.getByText('Сократите сообщение до 2000 символов')).toBeVisible();
  await expect(dialog.getByLabel('Сообщение ученику')).toHaveValue(tooLongResponse);
  await dialog.getByLabel('Сообщение ученику').fill(proposal);
  // Only free slots for the selected date are rendered. Use day tabs, not an
  // assumption that the first day's remaining availability includes two times.
  const dayTabs = dialog.getByRole('tablist', { name: 'День' }).getByRole('tab');
  const slotGroup = dialog.getByRole('tabpanel');
  const availableSlots = slotGroup.locator('button.slot:enabled');
  await expect(dayTabs.first()).toBeVisible();
  if (!api) await expect(availableSlots).toHaveCount(1);
  const numberOfDays = await dayTabs.count();
  for (let index = 0; index < numberOfDays && (await availableSlots.count()) < 2; index++) {
    const day = dayTabs.nth(index);
    if ((await day.getAttribute('aria-selected')) === 'true') continue;
    await day.click();
    await expect(day).toHaveAttribute('aria-selected', 'true');
  }
  expect(await availableSlots.count(), 'Нужен день с двумя доступными окнами').toBeGreaterThanOrEqual(2);
  const chosenDay = await dayTabs.filter({ visible: true }).and(dialog.getByRole('tab', { selected: true })).getAttribute('aria-label');
  const chosenTimes = [await availableSlots.nth(0).innerText(), await availableSlots.nth(1).innerText()];
  expect(new Set(chosenTimes).size).toBe(2);
  await availableSlots.nth(0).click();
  await availableSlots.nth(1).click();
  await expect(dialog.locator('.slot.sel')).toHaveCount(2);
  await expect(slotGroup.getByRole('button', { pressed: true })).toHaveCount(2);
  // The browser is set to UTC, but each proposal must retain the Moscow date
  // and time shown when it was selected, not silently convert either role.
  const offeredTimes = chosenTimes.map((time) => `${chosenDay}, ${time}`);
  await expect(dialog.locator('.trk-chosen-chip')).toHaveText(offeredTimes);
  const send = dialog.getByRole('button', { name: 'Отправить', exact: true });
  let postedSlots: string[] | null = null;
  if (api) {
    const [submission] = await Promise.all([
      page.waitForRequest((req) => req.method() === 'POST' && req.url() === `${api}/requests/${requestId}/responses`),
      send.click(),
    ]);
    postedSlots = submission.postDataJSON().slots;
    expect(postedSlots).toEqual([expect.any(String), expect.any(String)]);
    expect(postedSlots?.map(bookingTimeLabel)).toEqual(chosenTimes);
    expect(postedSlots?.map(bookingDayLabel)).toEqual([chosenDay, chosenDay]);
  } else {
    await send.click();
  }
  await expect(dialog).toBeHidden();
  await page.reload();
  const answered = page.getByRole('article').filter({ hasText: description });
  await expect(answered.getByText('Вы откликнулись')).toBeVisible();
  await expect(answered.getByRole('button', { name: 'Откликнуться' })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await page.context().clearCookies();
  await logout(page);

  await loginStudent();
  await page.goto(requestUrl);
  const responseCard = page.getByRole('article').filter({ has: page.getByText(proposal, { exact: true }) });
  await expect(responseCard.getByText('Предложенное время (МСК, без брони):')).toBeVisible();
  for (const time of offeredTimes) await expect(responseCard.getByText(time, { exact: true })).toBeVisible();
  if (api) {
    expect(await localGet(page, api, `/requests/${requestId}/responses`)).toEqual([
      expect.objectContaining({ tutorId, status: 'sent', message: proposal, slots: postedSlots }),
    ]);
    expect(await localGet(page, api, '/me/conversations')).not.toContainEqual(expect.objectContaining({tutorId}));
  }
  await expectNoHorizontalScroll(page);
  await expect(page.locator('a[href^="/book/"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Принять и написать' }).click();
  await expect(page.getByLabel('Сообщение', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const chatUrl = page.url();
  const chatId = new URL(chatUrl).pathname.split('/').pop();
  const messages = `/conversations/${chatId}/messages`;
  if (api) expect(await localGet(page, api, messages)).toEqual([]);
  await page.getByLabel('Сообщение', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
  await page.goto(requestUrl);
  await expect(page.getByText('Отклик принят', { exact: true })).toBeVisible();
  for (const time of offeredTimes) await expect(responseCard.getByRole('link', { name: time, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Открыть чат' }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(chatUrl);

  if (!api) {
    await page.goto(requestUrl);
    await page.getByRole('button', { name: 'Снять с публикации' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Снять', exact: true }).click();
    await expect(page.getByText('Закрыта', { exact: true })).toBeVisible();
    await page.goto('/me/requests');
    await page.getByRole('tab', { name: 'Закрытые' }).click();
    await page.getByRole('article').filter({ hasText: description }).getByRole('link', { name: 'Отклики' }).click();
    await expect(page).toHaveURL(requestUrl);
    await expect(page.getByRole('button', { name: 'Снять с публикации' })).toHaveCount(0);
    await responseCard.getByRole('button', { name: 'Открыть чат' }).click();
    await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
    await expect(page).toHaveURL(chatUrl);
  }

  if (api) {
    expect((await localGet(page, api, '/me/conversations')).filter((chat: { tutorId: string }) => chat.tutorId === tutorId))
      .toEqual([expect.objectContaining({ id: chatId, tutorId })]);
    expect(await localGet(page, api, '/me/lessons?scope=upcoming')).toEqual([]);

    await page.context().clearCookies();
    await loginTutor();
    await page.goto('/tutor/chats');
    await page.locator('.tg-row').filter({ hasText: text }).click();
    await expect(page).toHaveURL(baseURL + '/tutor/chats/' + chatId);
    await expect(page.locator('.tg-thread').getByText(text, { exact: true })).toBeVisible();
    expect(await localGet(page, api, messages)).toEqual([expect.objectContaining({ text })]);

    const reply = 'На диагностике решим несколько задач и обсудим ошибки.';
    await page.getByLabel('Сообщение', { exact: true }).fill(reply);
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(page.locator('.tg-thread').getByText(reply, { exact: true })).toBeVisible();
    await page.context().clearCookies();
    await loginStudent();
    await page.goto(chatUrl);
    await expect(page.locator('.tg-thread').getByText(reply, { exact: true })).toBeVisible();
    expect(await localGet(page, api, messages)).toEqual([expect.objectContaining({ text }), expect.objectContaining({ text: reply })]);
    expect(writes.filter((path) => /^\/(bookings|payments)(\/|$)/.test(path))).toEqual([]);
  }
});

test('свой предмет заменяет выбранный и виден в заявке репетитору', async ({ page,baseURL }) => {
  const description='Хочу научиться играть'+await freshStudent(page,baseURL);
  await page.goto('/me/requests/new');
  const physics = page.getByRole('button', { name: 'Физика', exact: true });
  await physics.click();
  await expect(physics).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Другой предмет', exact: true }).click();
  await expect(physics).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('Какой предмет').fill('Шахматы');
  await page.getByRole('button', { name: 'Студент', exact: true }).click();
  await page.getByRole('button', { name: 'Домашние задания' }).click();
  await expect(page.getByRole('heading', { name: 'Бюджет за урок, ₽' })).toBeVisible();
  await page.getByRole('button', { name: 'Выходные' }).click();
  await page.getByLabel('До, ₽').fill('900');
  await page.getByLabel('Описание задачи').fill(description);
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  // The confirmation overlay precedes navigation. Wait for the loaded detail, not just a URL change.
  await expect(page.getByRole('heading', { name: 'Ваша заявка', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
  await expect(page.getByRole('article').filter({ hasText: description }).getByRole('heading', { name: 'Шахматы', exact: true })).toBeVisible();
  await expect(page.getByText('до 900 ₽').first()).toBeVisible();
  await page.context().clearCookies();
  await logout(page);

  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  await expect(page.getByText(description,{exact:true})).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: description }).getByRole('heading', { name: 'Шахматы', exact: true })).toBeVisible();
});

test('лента заявок: пустую выдачу можно сбросить, пустая доска не предлагает менять предмет', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Меняем только локальные демоданные');
  await login(page, 'student');
  await page.goto('/requests');
  const cards = page.getByRole('article');
  await expect(cards.first()).toBeVisible();
  await page.getByLabel('Предмет', { exact: true }).selectOption({ label: 'Физика' });
  await expect(page.getByText('Заявок по этому предмету нет')).toBeVisible();
  await expectNoHorizontalScroll(page);
  const reset = page.getByRole('button', { name: 'Сбросить фильтр' });
  await expect(reset).toBeVisible();
  await reset.click();
  await expect(cards.first()).toBeVisible();

  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...state, requests: [], responses: [] }));
  });
  await page.reload();
  await expect(page.getByText('Открытых заявок пока нет')).toBeVisible();
  await expect(reset).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

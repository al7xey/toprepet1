import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

test('empty schedule: submit a new listing, wait for review, and publish only on approval', async ({ page, request, baseURL }) => {
  const api = process.env.E2E_API_URL;
  const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!loopback.test(baseURL ?? '') || !loopback.test(api ?? '') || !process.env.E2E_REVIEW_MODERATOR || !process.env.E2E_CONTACT_TEST_DIR, 'Disposable local moderation server only');
  const headers = { Origin: baseURL! };
  const identity = { email: randomUUID()+'@example.invalid', password: randomBytes(32).toString('base64url') };
  expect((await page.request.post(api+'/auth/signup', { headers, data: {...identity, role:'tutor', name:'Тестовый преподаватель', termsVersion:SIGNUP_TERMS_VERSION} })).status()).toBe(201);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a058AAAAASUVORK5CYII=', 'base64');
  await page.goto('/tutor/profile/edit');
  await page.locator('input[type="file"]').first().setInputFiles({ name:'sample.png', mimeType:'image/png',buffer:png });
  await expect(page.getByAltText('Фото: Тестовый преподаватель')).toBeVisible();
  const next = page.getByRole('button', {name:'Дальше',exact:true});
  await next.click();
  await page.getByRole('button',{name:'Физика',exact:true}).click();
  await next.click();
  await page.getByLabel('Цена за 60 минут, ₽').fill('1500');
  await page.getByLabel('Формат занятий').selectOption('online');
  await page.getByLabel('Длительность урока',{exact:true}).selectOption('45');
  await next.click();
  await expect(page.getByText('Расписание необязательно.',{exact:false})).toBeVisible();
  await next.click();
  // Out-of-band operator simulates delivery locally; no HTTP client can retrieve the code.
  for (const channel of ['email','phone'] as const) {
    const label = channel === 'email' ? 'почту' : 'телефон';
    if (channel === 'phone') await page.getByLabel('Тестовый телефон').fill('+12025550100');
    await page.getByRole('button',{name:'Проверить '+label,exact:true}).click();
    const challenge=await page.getByTestId('challenge-'+channel).innerText();
    const env={ PATH:process.env.PATH, HOME:process.env.HOME, DEBUG:'1', TOPREPET_LOCAL_AI_PREVIEW:'1', DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3' };
    const passcode=execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'preview_contact_code',challenge],
      {cwd:process.env.E2E_CONTACT_TEST_DIR,env,encoding:'utf8'}).trim();
    await page.getByLabel('Код: '+(channel==='email'?'почта':'телефон')).fill(passcode);
    await page.getByRole('button',{name:'Подтвердить '+label,exact:true}).click();
    await expect(page.getByText(channel==='email'?'Почта подтверждена на стенде':'Телефон подтверждён на стенде')).toBeVisible();
  }
  await page.getByRole('button',{name:'Отправить на проверку',exact:true}).click();
  await expect(page.getByText('Анкета отправлена на проверку',{exact:true}).first()).toBeVisible();
  const self = await (await page.request.get(api+'/tutor/profile')).json();
  expect(self.status).toBe('review');
  const id = self.slug;
  expect(id).toBeTruthy();
  expect((await request.get(api+'/tutors/'+id)).status()).toBe(404);
  expect((await request.post(api+'/auth/login',{headers,data:{email:'moderator@example.invalid', password:process.env.E2E_REVIEW_MODERATOR}})).ok()).toBe(true);
  expect((await request.post(api+'/admin/profiles/'+id,{headers,data:{approve:true}})).ok()).toBe(true);
  const card = await (await request.get(api+'/tutors/'+id)).json();
  expect(card.lessonFormat).toBe('online');
  expect(card.durations).toEqual([45]);
});

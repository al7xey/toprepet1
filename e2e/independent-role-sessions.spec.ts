import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

test('two browser sessions retain independent student and tutor workspaces', async ({ browser, page, baseURL }) => {
  const api = process.env.E2E_API_URL;
  const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!loopback.test(baseURL ?? '') || !loopback.test(api ?? '') || !process.env.E2E_DUAL_ROLE_PREVIEW, 'Isolated preview with session switching only');
  const headers = {Origin: baseURL!};
  const identity = {email: randomUUID()+'@example.invalid', password: randomBytes(32).toString('base64url')};
  const response = await page.request.post(api+'/auth/signup',{headers, data:{...identity, name:'Ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(response.status()).toBe(201);
  expect((await page.request.post(api+'/me/onboarding',{headers,data:{forWhom:'Для себя',subjects:['Физика'],goal:'Экзамен'}})).ok()).toBe(true);
  const other = await browser.newContext({ baseURL });
  try {
    const second = await other.newPage();
    expect((await second.request.post(api+'/auth/login',{headers,data:identity})).ok()).toBe(true);
    await page.goto('/me/account');
    await second.goto('/me/account');
    const switcher = 'Перейти в режим преподавателя';
    await page.getByRole('button',{name:switcher}).click();
    await expect(page).toHaveURL(/\/tutor\//);
    await second.reload();
    await expect(second.getByRole('button',{name:switcher})).toBeVisible();
    expect((await second.request.get(api+'/tutor/profile')).status()).toBe(403);
    expect((await page.request.get(api+'/tutor/profile')).ok()).toBe(true);
    await page.goto('/tutor/account');
    await page.getByRole('button',{name:'Перейти в режим ученика'}).click();
    await expect(page).toHaveURL(/\/me\//);
    expect((await (await second.request.get(api+'/auth/me')).json()).role).toBe('student');
  } finally {
    await other.close();
  }
});

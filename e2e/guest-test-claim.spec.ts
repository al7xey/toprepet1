import {randomBytes,randomUUID} from 'node:crypto';
import {test,expect} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {correctChoices,fillQuiz,percentages,quizSubmit} from './study-answers';

test('Гостевая попытка прикрепляется только после подтверждения; новый тест не затирает прежний',async({page,request,baseURL})=>{
  const api=process.env.E2E_API_URL,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!loop.test(api??'')||!loop.test(baseURL??''),'Отдельная локальная БД');
  const email=randomUUID()+'@example.invalid',password=randomBytes(32).toString('base64url');
  expect((await request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email,password,name:'Ученик стенда',role:'student',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  await page.goto('/learn/math/percent?practice=library');
  const correct=correctChoices(percentages.quiz);
  await fillQuiz(page,percentages.quiz,correct);await quizSubmit(page).click();await expect(page.getByRole('heading',{name:'Результат теста'})).toBeVisible();
  expect((await(await request.get(api+'/me/study-attempts')).json()).items).toHaveLength(0);
  await page.getByRole('button',{name:'Сохранить в своём профиле'}).click();
  await page.locator('input[type=email]').fill(email);await page.locator('input[type=password]').fill(password);await page.locator('form button[type=submit]').click();
  await expect(page.getByRole('heading',{name:'Сохранить гостевой результат?'})).toBeVisible();
  expect((await(await request.get(api+'/me/study-attempts')).json()).items).toHaveLength(0);
  await page.getByRole('button',{name:'Добавить в мой профиль'}).click();await expect(page.getByRole('link',{name:'Результаты в профиле'})).toBeVisible();
  const address=new URL(page.url());expect(address.searchParams.has('claim')).toBe(false);
  await page.getByRole('button',{name:'Пройти ещё раз'}).click();
  const next=[...correct];next[0]=(next[0]+1)%percentages.quiz[0].options.length;
  await fillQuiz(page,percentages.quiz,next);await quizSubmit(page).click();await page.getByRole('link',{name:'Результаты в профиле'}).click();
  await page.getByText('История попыток',{exact:true}).click();
  await expect(page.getByText('Ошибки в вопросах: 1',{exact:true})).toBeVisible();await expect(page.getByText('Без ошибок.',{exact:true})).toBeVisible();
  expect((await(await request.get(api+'/me/study-attempts')).json()).items).toHaveLength(2);
});

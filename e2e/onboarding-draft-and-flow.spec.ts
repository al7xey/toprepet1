import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import {randomUUID} from 'node:crypto';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
const host=/^http:\/\/127\.0\.0\.1:\d+$/;
const next='/teachers?sort=price_desc';
for(const width of [390,1440])test('Ученик не теряет ответы после обновления шага '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';
  test.skip(!host.test(baseURL??'')||!host.test(api),'Только временный локальный Django');
  await page.setViewportSize({width,height:width===390?844:900});await login(page,'student');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  await page.goto('/onboarding?next='+encodeURIComponent(next));
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  const capture=process.env.ONBOARDING_DRAFT_CAPTURE;
  await expect(page.getByRole('heading',{name:'Для кого занятия?',exact:true})).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  if(capture)await page.screenshot({path:capture+'-first-'+width+'.png'});
  await page.getByRole('tab',{name:'Для ребёнка',exact:true}).click();await btn('Дальше').click();
  await expect(page.getByRole('heading',{name:'Какие предметы нужны?',exact:true})).toBeVisible();
  if(capture)await page.screenshot({path:capture+'-empty-'+width+'.png'});
  await btn('Математика').click();const custom=page.getByRole('textbox',{name:'Другой предмет'});await custom.click();await custom.fill('Шахматы');await btn('Добавить').click();
  await expect(btn('Шахматы')).toHaveAttribute('aria-pressed','true');await btn('Дальше').click();
  const goal='Подготовиться к экзамену';await btn(goal).click();await page.reload();
  await expect(page.getByRole('heading',{name:'Какая цель?',exact:true})).toBeVisible();
  if(capture)await page.screenshot({path:capture+'-goal-'+width+'.png'});
  const selectedGoal=await btn(goal).getAttribute('aria-pressed');
  await btn('Назад').click();await expect(page.getByRole('heading',{name:'Какие предметы нужны?',exact:true})).toBeVisible();
  if(capture)await page.screenshot({path:capture+'-subjects-'+width+'.png'});
  expect(selectedGoal).toBe('true');await expect(btn('Математика')).toHaveAttribute('aria-pressed','true');await expect(btn('Шахматы')).toHaveAttribute('aria-pressed','true');
  await btn('Назад').click();await expect(page.getByRole('tab',{name:'Для ребёнка',exact:true})).toHaveAttribute('aria-selected','true');
  await btn('Дальше').click();await btn('Дальше').click();await expect(btn(goal)).toHaveAttribute('aria-pressed','true');await btn('Готово').click();
  await expect(page).toHaveURL(baseURL+next);
  const record=await page.request.post(api+'/me/data/export',{headers:{Origin:baseURL!},data:{password:'demo'}});expect(record.ok()).toBe(true);
  expect((await record.json()).onboarding).toEqual({forWhom:'Для ребёнка',subjects:['Математика','Шахматы'],goal});await expectNoHorizontalScroll(page);
  // Real browser Back re-enters the wizard after completing the request; it must not resurrect the submitted draft.
  expect(await page.evaluate(()=>sessionStorage.getItem('toprepet-onboarding-draft-v1'))).toBeNull();
  await page.goBack();await expect(page.getByRole('heading',{name:'Какие предметы нужны?',exact:true})).toBeVisible();
  await expect(btn('Математика')).toHaveAttribute('aria-pressed','false');await expect(btn('Шахматы')).toHaveCount(0);
  await btn('Назад').click();await expect(page.getByRole('tab',{name:'Для ребёнка',exact:true})).toHaveAttribute('aria-selected','false');
});

for(const width of [320,390,768,1440]) test('Один CTA и прозрачная навигация мастера '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Только временный локальный Django');
  await page.setViewportSize({width,height:width===320?680:width===1440?900:844});await login(page,'student');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/onboarding');
  const action=page.getByRole('button',{name:'Дальше',exact:true});
  const form=page.locator('.trk-onboarding-form');
  await expect(page.getByText('Шаг 1 из 3 · Необязательно',{exact:true})).toBeVisible();await expect(action).toBeInViewport();
  const size=()=>action.evaluate(el=>({button:el.getBoundingClientRect().width,form:el.closest('.trk-onboarding-form')!.getBoundingClientRect().width}));
  const first=await size();expect(first.button).toBeGreaterThanOrEqual(first.form-2);expect(await form.locator('[role=tab] svg').count()).toBe(0);
  await action.click();await expect(page.getByRole('heading',{name:'Какие предметы нужны?',exact:true})).toBeVisible();
  await expect(page.getByText('Шаг 2 из 3 · Необязательно',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Пропустить выбор предметов',exact:true})).toHaveCount(0);await expect(action).toHaveCount(1);await expect(action).toBeInViewport();
  const second=await size();expect(second.button).toBeGreaterThanOrEqual(second.form-2);
  const back=page.getByRole('button',{name:'Назад',exact:true}),heading=page.getByRole('heading',{name:'Какие предметы нужны?',exact:true});
  await expect(back).toBeVisible(); const [b,h]=await Promise.all([back.boundingBox(),heading.boundingBox()]);expect(b!.x+b!.width).toBeLessThanOrEqual(h!.x+1);
  const card=await page.locator('.trk-auth-card').boundingBox();expect(Math.abs(b!.x-card!.x)).toBeLessThan(3);
  expect(Math.abs((h!.x+h!.width/2)-(card!.x+card!.width/2))).toBeLessThan(4);
  await expect(heading).toHaveCSS('outline-style','none');
  await expect(form.getByRole('button',{name:'Назад',exact:true})).toHaveCount(0);
  const math=page.getByRole('button',{name:'Математика',exact:true});await math.click();await expect(math).toHaveAttribute('aria-pressed','true');await math.click();await expect(math).toHaveAttribute('aria-pressed','false');
  await expectNoHorizontalScroll(page);await action.click();await page.getByRole('button',{name:'Готово',exact:true}).click();await expect(page).toHaveURL(/\/teachers\/?$/);
});

test('Черновик разделен по аккаунтам и очищается при явном выходе',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Только временный локальный Django');
  await login(page,'student');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/onboarding?step=2');
  const math=page.getByRole('button',{name:'Математика',exact:true});await math.click();await expect(math).toHaveAttribute('aria-pressed','true');
  // Switch account directly via the actual local API; even without the SPA logout handler the next account must not see the previous answers.
  const headers={Origin:baseURL!};expect((await page.request.post(api+'/auth/logout',{headers,data:{}})).status()).toBe(204);
  const email='local-onboarding-'+randomUUID()+'@example.invalid',password='Synthetic-'+randomUUID();
  const signup=await page.request.post(api+'/auth/signup',{headers,data:{email,password,name:'Синтетический второй ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}});expect(signup.status()).toBe(201);
  await page.goto('/onboarding?step=2');await expect(math).toHaveAttribute('aria-pressed','false');
  const physics=page.getByRole('button',{name:'Физика',exact:true});await physics.click();await page.reload();await expect(physics).toHaveAttribute('aria-pressed','true');
  await page.goto('/me/account/settings');await page.getByRole('button',{name:'Выйти',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Выйти',exact:true}).click();await expect(page).toHaveURL(baseURL+'/');
  await login(page,email,password);await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/onboarding?step=2');await expect(physics).toHaveAttribute('aria-pressed','false');await expect(math).toHaveAttribute('aria-pressed','false');
});

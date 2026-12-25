import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({browserName:'webkit'});

test('Заявки Pro: временная ошибка анкеты не лишает откликов без выхода', async ({page, baseURL}, info) => {
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(process.env.E2E_JOURNEY_MODE!=='request-profile-retry'||!process.env.E2E_JOURNEY_TEST_DIR||!local.test(api??'')||!local.test(baseURL??''),'Только отдельная SQLite с тестовым каталогом, без платных вызовов.');
  await page.setViewportSize({width:390,height:844});
  await login(page,'tutor');
  const current=await page.request.get(api+'/tutor/placement');
  expect(current.ok()).toBe(true);
  const {pro}=await current.json();
  if(pro.tier==='free') {
    // A voluntary trial in the isolated local database, never a purchase.
    const trial=await page.request.post(api+'/tutor/pro',{headers:{Origin:baseURL!},data:{action:'trial',revision:pro.revision}});
    expect(trial.ok()).toBe(true);
  }
  const dock=page.getByRole('navigation',{name:'Разделы',exact:true});
  await dock.getByRole('link',{name:'Профиль',exact:true}).click();
  await page.getByRole('link',{name:'Моя анкета',exact:true}).click();
  await page.getByRole('link',{name:'Результаты размещения'}).click();
  await expect(page.getByRole('heading',{name:'Результаты размещения'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Как находят вашу анкету'})).toBeVisible();
  await dock.getByRole('link',{name:'Заявки',exact:true}).click();
  const offers=page.getByRole('button',{name:'Откликнуться',exact:true});
  const failed=page.getByRole('alert').filter({hasText:'Не удалось проверить анкету'});
  await expect(offers.first()).toBeEnabled();
  await expect(failed).toHaveCount(0);
  await dock.getByRole('link',{name:'Профиль',exact:true}).click();
  let requests=0, recover=false, release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route(api+'/tutor/profile',async route=>{
    requests++;
    if(recover){await gate; return route.continue();}
    return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},contentType:'application/json',body:JSON.stringify({message:'Временная ошибка анкеты'})});
  });
  await dock.getByRole('link',{name:'Заявки',exact:true}).click();
  await expect(failed).toBeVisible();
  await expect(offers.first()).toBeDisabled();
  await expect(page.getByRole('link',{name:'Перейти к Pro'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Заполнить анкету'})).toHaveCount(0);
  if(process.env.REQUEST_RETRY_EVIDENCE&&info.project.name==='chromium') await page.screenshot({path:process.env.REQUEST_RETRY_EVIDENCE});
  await page.getByText('Сохранённые поиски',{exact:true}).click();
  const subject=page.getByLabel('Предмет поиска'), budget=page.getByLabel('Бюджет ученика от, ₽'), duration=page.getByLabel('Длительность занятия');
  await subject.selectOption({label:'Английский язык'});
  await budget.fill('1200');
  await duration.selectOption('60');
  const before=page.url(), initial=requests;
  recover=true;
  try {
    await failed.getByRole('button',{name:'Повторить'}).click();
    await expect.poll(()=>requests).toBeGreaterThan(initial);
    await expect(page.getByText('Проверяем анкету…',{exact:true})).toBeVisible();
    await expect(offers.first()).toBeDisabled();
    await expect(page).toHaveURL(before);
  } finally {release();}
  await expect(failed).toHaveCount(0);
  await expect(offers.first()).toBeEnabled();
  await expect(subject).toHaveValue('Английский язык');
  await expect(budget).toHaveValue('1200');
  await expect(duration).toHaveValue('60');
  await expect(page).toHaveURL(before);
  await expectNoHorizontalScroll(page);
});

import { expect,test } from '@playwright/test';

test('signing in resumes the request draft without publishing', async({page},info) => {
  test.setTimeout(180000); await page.goto('/me/requests/new');
  const wizard=page.locator('.p-request-wizard');
  for(const name of ['Математика','5–9 класс','Домашние задания','Дальше','Будни вечером'])
    await wizard.getByRole('button',{name,exact:true}).click();
  await wizard.getByLabel('Описание задачи').fill('Сохранить без публикации');
  const phase=process.env.UX_PHASE;
  const cta=wizard.getByRole('button',{name:phase==='before'?'Войти и опубликовать':'Войти',exact:true});
  await cta.scrollIntoViewIfNeeded();
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/guest-request-cta-'+(phase||'after')+'-'+info.project.name+'.png'});
  await cta.click(); await expect(page).toHaveURL(/\/login/);
  const count=()=>page.evaluate(()=>(JSON.parse(localStorage.getItem('toprepet-mock-v5') ?? '{}').requests ?? []).filter((r:unknown) => JSON.stringify(r).includes('Сохранить без публикации')).length);
  expect(await count()).toBe(0);
  await page.locator('input[type=email]').fill('olga@mail.ru'); await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(wizard.getByLabel('Описание задачи')).toHaveValue('Сохранить без публикации',{timeout:60000});
  await expect(wizard.getByRole('button',{name:'Опубликовать',exact:true})).toBeVisible();
  expect(await count()).toBe(0);
});

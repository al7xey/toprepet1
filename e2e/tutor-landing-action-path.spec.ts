import {expect, test} from '@playwright/test';
import {login} from './helpers';

for(const width of [390,1440]) test('Лендинг преподавателя ведет к анкете и созданию материалов '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL, local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(baseURL??'')||(!!api&&!local.test(api)),'Только локальные демо и тестовый Django');
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  await page.setViewportSize({width,height:width===390?844:900});
  await login(page,'tutor');
  await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  await page.goto('/for-repetitor');
  const header=page.locator('main > .trk-pagehead');
  await expect(header.getByRole('heading',{name:'Разместите анкету репетитора'})).toBeVisible();
  if(process.env.TUTOR_PATH_CAPTURE)await page.screenshot({path:process.env.TUTOR_PATH_CAPTURE+'-header-'+width+'.png'});
  const sample=page.getByRole('heading',{name:'Расскажите, как вы преподаёте'}).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," panel ")][1]');
  await sample.scrollIntoViewIfNeeded();
  if(process.env.TUTOR_PATH_CAPTURE)await page.screenshot({path:process.env.TUTOR_PATH_CAPTURE+'-material-'+width+'.png'});
  const hero=header.getByRole('link',{name:'Моя анкета',exact:true});
  await expect(hero).toHaveAttribute('href','/tutor/profile');
  await hero.click();
  await expect(page.getByRole('heading',{name:'Моя анкета',exact:true})).toBeVisible();
  await page.goto('/for-repetitor');
  const material=sample.getByRole('link',{name:'Добавить материал',exact:true});
  await expect(material).toHaveAttribute('href','/tutor/materials');
  await material.click();
  await expect(page.getByRole('heading',{name:'Бесплатные материалы',exact:true})).toBeVisible();
});

for(const width of [390,1440]) test('У ученика ссылка ведёт в его профиль, а не в повторную регистрацию '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL, local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только тестовый Django');
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  await page.setViewportSize({width,height:width===390?844:900});
  await login(page,'student');
  await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  await page.goto('/for-repetitor');
  const entry=page.locator('main > .trk-pagehead').getByRole('link',{name:/^(Перейти в кабинет|Сменить режим в профиле)$/});
  const text=await entry.textContent();
  await expect(entry).toHaveAttribute('href','/me/account');
  await entry.click();
  await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  if(text==='Сменить режим в профиле')await expect(page.getByRole('button',{name:'Перейти в режим преподавателя'})).toBeVisible();
});

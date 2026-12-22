import { test, expect } from '@playwright/test';
import { login } from './helpers';
test.setTimeout(120000);

test('help provides answers for the signed-in tutor', async ({page},info) => {
  await login(page,'tutor');
  await page.goto('/help');
  const faq = page.getByRole('heading',{name:'Вопросы и ответы'});
  await faq.scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready);
  if (process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/help-'+process.env.UX_PHASE+'-'+info.project.name+'.png'});
  await expect(page.getByText('Как появляются ученики?', {exact:true})).toBeVisible();
  await expect(page.getByText('Как записаться на занятие?', {exact:true})).toHaveCount(0);
  expect(await page.locator('main script[type="application/ld+json"]').allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining('Как появляются ученики?')]));
});

test('home prioritizes the search and submits the entered subject',async ({page},info)=>{
  await page.goto('/');
  const search=page.getByRole('searchbox');
  await search.waitFor({state:'visible', timeout:45000});
  await expect(search).toBeInViewport();
  await expect(page.getByText('Сравните цены и расписание.',{exact:false})).toHaveCount(0);
  await page.evaluate(()=>document.fonts.ready);
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/home-after-'+info.project.name+'.png'});
  await search.fill('Физика');
  await search.press('Enter');
  await expect(page).toHaveURL(/teachers\?query=/);
});

test('catalog prioritizes subject on unrated cards without hiding real reviews', async({page},info)=>{
  await page.goto('/teachers');
  const card=page.locator('.tutor-card').filter({hasText:'Анна Соколова'}).first();
  await expect(card).toBeVisible();
  await expect(card.locator('.tutor-card-review-label')).toHaveCount(0);
  await expect(card.locator('.tutor-card-subject')).toContainText('Математика');
  const rated=page.locator('.tutor-card').filter({hasText:'Екатерина Морозова'}).first();
  await expect(rated.getByLabel(/^Оценка/)).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/catalog-after-'+info.project.name+'.png'});
});

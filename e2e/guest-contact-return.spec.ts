import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

for (const width of [320,390,1440]) test(`Гостевое сообщение из анкеты: возврат к исходному поиску · ${width}`, async ({page,baseURL,browserName}) => {
  const api=process.env.E2E_API_URL, local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR || !local.test(baseURL??'') || !local.test(api??''),'Only isolated local Django');
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const writes:string[]=[];
  page.on('request',req=>{if(req.method()==='POST'&&/\/conversations(?:\/|$)/.test(new URL(req.url()).pathname))writes.push(req.url());});
  await page.setViewportSize({width,height:width===320?568:width===390?844:900});
  const catalogPath='/teachers/?query=Математика&subject=Математика&durationMin=60&sort=price_asc';
  await page.goto(catalogPath);
  const card=page.locator('a.tc').first();
  await expect(card).toBeVisible();
  const catalogURL=page.url();
  const tutor=await card.getAttribute('data-tutor-id');
  await card.click();
  const profileURL=page.url();
  await expect(page.locator('#tutor-name')).toBeVisible();
  await page.getByRole('button',{name:'Написать',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Сообщение',exact:true})).toBeVisible();
  await page.getByRole('textbox',{name:'Ваше сообщение'}).fill('Синтетический вопрос, не отправлять');
  await page.getByRole('link',{name:'К анкете',exact:true}).click();
  await expect(page.locator('#tutor-name')).toBeVisible();
  const returnedProfile=page.url();
  if(width<761)await page.locator('.trh-pf-photo .trh-pf-back').click();
  else await page.locator('.trh-pf-backwrap .trk-back').click();
  await expect(page).not.toHaveURL(returnedProfile);
  expect(returnedProfile).toBe(profileURL);
  await expect(page.getByRole('heading',{name:'Репетиторы',exact:true})).toBeVisible();
  await expect(page).toHaveURL(catalogURL);
  await expect(page.getByRole('searchbox')).toHaveValue('Математика');
  await expect(page.locator(`[data-tutor-id="${tutor}"]`)).toBeVisible();
  await expectNoHorizontalScroll(page);
  const proof=process.env.GUEST_RETURN_PROOF;
  if(proof){
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:`${proof}/guest-contact-return-${width}-${browserName}.png`,animations:'disabled'});
  }
  expect(writes).toHaveLength(0);
});

for (const width of [320,390]) test(`Гостевое сообщение из списка готовых помочь: возврат одним действием · ${width}`,async ({page,baseURL,browserName})=>{
  const api=process.env.E2E_API_URL, local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR || !local.test(baseURL??'') || !local.test(api??''),'Only isolated local Django');
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const writes:string[]=[];
  page.on('request',req=>{if(req.method()==='POST'&&/\/conversations(?:\/|$)/.test(new URL(req.url()).pathname))writes.push(req.url());});
  await page.setViewportSize({width,height:844});
  const response=await page.request.get(api+'/tutors/anna-sokolova');
  expect(response.ok()).toBe(true);
  const tutor=await response.json();
  await page.route(api+'/ready-tutors',route=>route.fulfill({json:[{tutor,until:new Date(Date.now()+60*60*1000).toISOString()}]}));
  await page.goto('/ready');
  await page.getByRole('link',{name:'Написать в чат',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Сообщение',exact:true})).toBeVisible();
  const proof=process.env.GUEST_RETURN_PROOF;
  if(proof) await page.screenshot({path:`${proof}/guest-ready-return-${width}-${browserName}.png`,animations:'disabled'});
  await expect(page.getByRole('link',{name:'К готовым помочь сейчас',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'К готовым помочь сейчас',exact:true}).click();
  await expect(page).toHaveURL(/\/ready\/?$/);
  await expect(page.getByRole('list',{name:'Репетиторы онлайн'})).toBeVisible();
  if(proof) await page.screenshot({path:`${proof}/guest-ready-destination-${width}-${browserName}.png`,animations:'disabled'});
  expect(writes).toHaveLength(0);
});

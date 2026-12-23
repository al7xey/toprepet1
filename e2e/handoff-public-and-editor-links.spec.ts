import {expect,test} from '@playwright/test';
const shape=(s:string)=>s.replace(/\/$/,'')||'/';
test('Остальные прямые адреса Handoff: публичные страницы, отсутствующий материал, гостевой черновик и отдельный вход редактора',async({page,baseURL})=>{
 const api=process.env.E2E_API_URL;test.skip(!api||!process.env.E2E_JOURNEY_TEST_DIR||!baseURL?.startsWith('http://127.0.0.1:'),'Изолированная БД');test.setTimeout(160000);
 const local=new Set([new URL(baseURL!).origin,new URL(api!).origin]);
 await page.context().route(/^https?:/,route=>local.has(new URL(route.request().url()).origin)?route.continue():route.abort());
 const rows:[string,RegExp][]=[
 ['/',/репетитор/i],['/teachers',/репетитор/i],['/ready',/готовы помочь/i],['/teachers/missing-test-listing',/не найд|недоступ/i],
 ['/learn',/тестирование/i],['/learn/math/topic-without-example',/не найд|недоступ/i],['/assistant',/ИИ|помощник|репет/i],['/for-repetitor',/репетитор|преподават/i],
 ['/blog',/блог/i],['/blog/rubrics/no-such-rubric',/рубрика не найдена/i],['/blog/articles/no-such-post',/статья не найдена/i],
 ['/help',/помощь|вопрос/i],['/legal',/документы/i],['/legal/terms',/соглашение|правила|условия|оферта/i],
 ['/login',/вход/i],['/signup',/регистрация/i],['/auth/verify',/подтвер|ссылка/i],['/reset-password',/сброс|пароль/i],
 ['/me/requests/new',/какая помощь|создать заявку|заявка|нужен репетитор/i],['/pricing',/подписк|тариф|стоимость/i],
 ];
 const failures:string[]=[];
 for(const [url,caption] of rows)await test.step(url,async()=>{
  const tab=await page.context().newPage();try{await tab.goto(url);await expect(tab.getByRole('heading',{name:caption}).first()).toBeVisible({timeout:7000});expect(shape(new URL(tab.url()).pathname)).toBe(shape(url));}catch(error){failures.push(url+': '+(await tab.getByRole('heading').allTextContents()).slice(0,3).join(' / ')+' '+new URL(tab.url()).pathname);void error;}finally{await tab.close();}
 });
 for(const path of ['/account/subscription','/checkout/missing-local-order']) {
  const tab=await page.context().newPage();try{await tab.goto(path);await expect.poll(()=>new URL(tab.url()).searchParams.get('next')).toBe(path);await expect(tab.getByRole('heading',{name:'Вход',exact:true})).toBeVisible();}finally{await tab.close();}
 }
 for(const path of ['/blog/admin/login','/blog/admin','/blog/admin/articles','/blog/admin/articles/new','/blog/admin/articles/edit','/blog/admin/categories']){
  const tab=await page.context().newPage();try{await tab.goto(path);await expect.poll(()=>shape(new URL(tab.url()).pathname)).toBe('/blog/admin/login');await expect(tab.locator('input[type=password]')).toBeVisible();}finally{await tab.close();}
 }
 // No verification owner in a fresh browser: the page must offer recovery or navigate to its ordinary auth route.
 const verify=await page.context().newPage();try{await verify.goto('/verify-email');await expect(verify.getByRole('heading',{name:/почт|вход|регистрация/i}).first()).toBeVisible();}finally{await verify.close();}
 expect(failures).toEqual([]);
});

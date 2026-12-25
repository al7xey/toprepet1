import {expect,test,type Page,type Browser} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {login,expectNoHorizontalScroll} from './helpers';
import type {StudyRequest, RequestResponse, Conversation} from '../frontend/src/new-design/api/types';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
async function fixture(page:Page,browser:Browser,baseURL:string,api:string){
  const headers={Origin:baseURL},email=randomUUID()+'@example.invalid';
  const signed=await page.request.post(api+'/auth/signup',{headers,data:{email,password:randomBytes(32).toString('base64url'),name:'Участник стенда',role:'student',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signed.status()).toBe(201);
  if(!(await signed.json()).emailVerified){
    const proof=await page.request.get(api+'/_test/email-token',{params:{email,kind:'verify'}});
    expect(proof.status()).toBe(200);expect((await page.request.post(api+'/auth/verify',{headers,data:{token:(await proof.json()).token}})).ok()).toBe(true);
  }
  const created=await page.request.post(api+'/requests',{headers,data:{subjects:['Английский язык'],customSubject:'',goal:'Подтянуть грамматику',level:'9 класс',description:'Синтетическая задача для проверки отклика',budgetMax:2000,schedule:[]}});
  expect(created.status()).toBe(201);const request=await created.json() as StudyRequest;
  const peer=await browser.newContext({baseURL});
  try {
    await peer.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    const teacher=await peer.newPage();await login(teacher,'tutor');
    const sent=await teacher.request.post(api+'/requests/'+request.id+'/responses',{headers,data:{price:1200,durationMin:60,message:'Предлагаю разобрать грамматику на первом занятии.',slots:[]}});
    expect(sent.status()).toBe(201);return {request,response:await sent.json() as RequestResponse};
  }finally{await peer.close()}
}
for(const width of [390,1440])test.describe('Отклик ученика '+width,()=>{
  test.beforeEach(async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическими заявками');
    await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
  });
  test('Неопределенное принятие отклика восстанавливает настоящий чат, а не повторяет POST',async({page,browser,baseURL})=>{
    const api=process.env.E2E_API_URL!,{request,response}=await fixture(page,browser,baseURL!,api);
    const url=api+'/requests/'+request.id+'/responses',accept=url+'/'+response.id+'/accept',detail='/me/requests/'+request.id;
    let blocked=false,writes=0,reads=0;
    await page.route(url,r=>{reads++;return blocked?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.continue()});
    await page.route(accept,async r=>{
      writes++;if(writes===1){if(width===390){const saved=await r.fetch();expect(saved.status()).toBe(200)}blocked=true;return r.fulfill({status:503,json:{message:'Ответ принятия потерян'}})}
      return r.continue();
    });
    await page.goto(detail);
    const card=page.locator('.p-response-card').filter({hasText:response.message}),start=card.getByRole('button',{name:'Принять и написать',exact:true});
    await start.click();
    await expect(card.getByRole('alert').filter({hasText:/Не удалось подтвердить принятие|Ответ принятия потерян/})).toBeVisible();
    if(process.env.RESPONSE_CAPTURE)await page.screenshot({path:process.env.RESPONSE_CAPTURE+'-unknown-'+width+'.png'});
    const verify=card.getByRole('button',{name:'Проверить принятие',exact:true});
    await expect(verify).toBeVisible();await expect(start).toHaveCount(0);expect(writes).toBe(1);
    const prior=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(prior);await expect(verify).toBeEnabled();expect(writes).toBe(1);
    blocked=false;await verify.click();
    if(width===1440){await expect(start).toBeEnabled();expect(writes).toBe(1);await start.click()}
    await expect(page).toHaveURL(/\/me\/chats\/c-[^/]+$/);
    const chats=await (await page.request.get(api+'/me/conversations')).json() as Conversation[];
    expect(chats).toHaveLength(1);expect(chats[0].tutorId).toBe(response.tutorId);
    expect(page.url()).toContain(chats[0].id);
    expect((await (await page.request.get(url)).json() as RequestResponse[])[0].status).toBe('accepted');
    expect(writes).toBe(width===390?1:2);
    expect(await (await page.request.get(api+'/conversations/'+chats[0].id+'/messages')).json()).toHaveLength(0);
    expect(await (await page.request.get(api+'/me/lessons?scope=upcoming')).json()).toHaveLength(0);
    const back=page.getByRole('link',{name:'К заявке',exact:true});
    await expect(back).toHaveAttribute('href',detail);await back.click();await expect(page).toHaveURL(new RegExp(detail+'$'));
    await expect(card.getByRole('button',{name:'Открыть чат',exact:true})).toBeVisible();
    await card.getByRole('button',{name:'Открыть чат',exact:true}).click();
    await expect(page).toHaveURL(new RegExp('/me/chats/'+chats[0].id+'$'));
    expect(writes).toBe(width===390?1:2);await expectNoHorizontalScroll(page);
  });
  test('После отказа доступа актуальное чтение убирает устаревшие приватные сведения и не повторяет ответ',async({page,browser,baseURL})=>{
    const api=process.env.E2E_API_URL!,{request,response}=await fixture(page,browser,baseURL!,api);
    const req=api+'/requests/'+request.id,url=req+'/responses',accept=url+'/'+response.id+'/accept';let denied=false,writes=0;
    await page.route(req,r=>denied?r.fulfill({status:403,json:{message:'Нет доступа'}}):r.continue());
    await page.route(url,r=>denied?r.fulfill({status:403,json:{message:'Нет доступа'}}):r.continue());
    await page.route(accept,r=>{writes++;denied=true;return r.fulfill({status:503,json:{message:'Ответ принятия потерян'}})});
    await page.goto('/me/requests/'+request.id);const card=page.locator('.p-response-card').filter({hasText:response.message});
    await card.getByRole('button',{name:'Принять и написать',exact:true}).click();
    await expect(page.getByText('Заявка недоступна',{exact:true}).or(page.getByText('Ответ принятия потерян',{exact:true}))).toBeVisible();
    if(process.env.RESPONSE_CAPTURE)await page.screenshot({path:process.env.RESPONSE_CAPTURE+'-denied-'+width+'.png'});
    await expect(page.getByText('Заявка недоступна',{exact:true})).toBeVisible();
    await expect(card).toHaveCount(0);await expect(page.getByText(request.description,{exact:true})).toHaveCount(0);
    await expect(page.getByRole('link',{name:'К моим заявкам'})).toHaveAttribute('href','/me/requests');
    expect(writes).toBe(1);await expectNoHorizontalScroll(page);
  });
});

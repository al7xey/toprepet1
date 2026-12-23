import {randomUUID,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Четыре входа: первый полезный продукт и первая переписка при добровольном учёте',async({page,browser,baseURL})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL;
  const loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir || !loop.test(baseURL??'') || !loop.test(api??''),'Только отдельная локальная БД');
  const env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3'};
  const manage=(...args:string[])=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),...args],{cwd:dir,env,encoding:'utf8'});
  const report=()=>JSON.parse(manage('journey_metrics'));
  const tutor='t-'+randomUUID();
  manage('shell','-c',"from django.conf import settings; from django.contrib.auth import get_user_model; from tutors.models import Tutor; assert settings._LOCAL_AI_PREVIEW; teacher=get_user_model().objects.create_user('"+tutor+"@example.invalid',role='tutor'); Tutor.objects.create(user=teacher,id='"+tutor+"',name='Учебный профиль',status='published',subjects=['Физика'])");
  const start=report();
  const storedChoice=(choice:string)=>localStorage.setItem('toprepet-cookie-consent-v1',JSON.stringify({version:1,choice,at:Date.now()}));
  // A route must not mark a visit before explicit permission.
  const excluded=await browser.newContext({baseURL});
  await excluded.addInitScript(storedChoice,'necessary');
  const quiet=await excluded.newPage();const beacons:string[]=[];
  quiet.on('request',r=>{if(r.url().includes('/local-journeys/'))beacons.push(r.url());});
  await quiet.goto('/teachers?utm_medium=organic');
  await expect(quiet.locator('h1')).toBeVisible();await quiet.goto('/learn');await expect(quiet.locator('h1')).toBeVisible();
  expect(await quiet.evaluate(()=>Object.keys(sessionStorage).filter(s=>s.startsWith('toprepet-local-product-journey')))).toEqual([]);
  expect(beacons).toEqual([]);await excluded.close();
  const student=randomUUID()+'@example.invalid';
  expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email:student,password:randomBytes(32).toString('base64url'),name:'Учебный ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  await page.addInitScript(storedChoice,'all');
  const startObservation=page.waitForResponse(r=>r.url()===api+'/local-journeys/start' && r.request().method()==='POST');
  await page.goto('/assistant?utm_medium=community');expect((await startObservation).status()).toBe(204);
  const profile=page.waitForResponse(r=>r.url()===api+'/local-journeys/value' && r.request().method()==='POST');
  await page.goto('/teachers/'+tutor);expect((await profile).status()).toBe(204);
  await page.getByRole('button',{name:'Написать',exact:true}).click();
  const box=page.getByRole('textbox',{name:'Сообщение',exact:true});
  for(const text of ['Учебное сообщение.','Второе учебное сообщение.']){
    await box.fill(text);await page.getByRole('button',{name:'Отправить',exact:true}).click();
    await expect(page.getByText(text,{exact:true})).toBeVisible();
  }
  const observed=report(); const before=start.first_visit_product.assistant;
  expect(observed.first_visit_product.assistant.observed_contacts).toBe(before.observed_contacts+1);
  expect(observed.first_visit_product.assistant.milestones.profile_view).toBe((before.milestones.profile_view??0)+1);
  const contacts=(r:ReturnType<typeof report>)=>r.known_student_first_product_and_contact_method.find((d:{first_product:string;traffic:string;contact_method:string})=>d.first_product==='assistant' && d.traffic==='community' && d.contact_method==='profile')?.dialogs??0;
  expect(contacts(observed)).toBe(contacts(start)+1);
  const walks=[['/teachers','catalog'],['/me/requests/new','request'],['/learn','test']];
  for(const [route,product] of walks){
    const c=await browser.newContext({baseURL});await c.addInitScript(storedChoice,'all');const screen=await c.newPage();
    const entering=screen.waitForResponse(r=>r.url()===api+'/local-journeys/start' && r.request().method()==='POST');
    await screen.goto(route+'?utm_medium=paid');const ev=await entering;expect(ev.status()).toBe(204);
    expect(ev.request().postDataJSON().product).toBe(product);await c.close();
  }
  const final=report();
  for(const product of ['request','test','catalog','assistant'])
    expect(final.first_visit_product[product].visits).toBe(start.first_visit_product[product].visits+1);
});

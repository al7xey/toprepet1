import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect,request as apiRequest,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {expectNoHorizontalScroll} from './helpers';

test('новые заявки и выбор отклика загружаются без потери черновика',async({page,baseURL},info)=>{
  const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Только временный синтетический Django');
  const headers={Origin:baseURL!};
  const actors=await Promise.all([0,1,2,3].map(()=>apiRequest.newContext()));
  try {
    for(const student of actors){
      const created=await student.post(api+'/auth/signup',{headers,data:{email:randomUUID()+'@example.invalid',role:'student',password:randomBytes(32).toString('base64url'),name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
      expect(created.status()).toBe(201);
    }
    const [owner,newStudent,thirdStudent,fourthStudent]=actors;
    const label='Подготовка к контрольной '+randomUUID().slice(0,8);
    const publish=async(student:typeof owner,text:string)=>{
      const response=await student.post(api+'/requests',{headers,data:{subjects:['Английский язык'],goal:'Подтянуть школьную программу',level:'6 класс',description:text,budgetMax:1800,budgetDurationMin:60}});
      expect(response.status()).toBe(201);
      return (await response.json()).id as string;
    };
    const first=await publish(owner,label+' Первая заявка');
    const tutorEmail=randomUUID()+'@example.invalid';
    const tutorSignup=await page.request.post(api+'/auth/signup',{headers,data:{email:tutorEmail,role:'tutor',password:randomBytes(32).toString('base64url'),name:'Репетитор стенда',termsVersion:SIGNUP_TERMS_VERSION}});
    expect(tutorSignup.status()).toBe(201);
    const manage=(...args:string[])=>execFileSync(process.env.E2E_JOURNEY_PYTHON??path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),...args],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:tutorEmail},encoding:'utf8'}).trim();
    manage('shell','-c',"import os; from django.conf import settings; from accounts.models import User; from tutors.models import Tutor; assert settings.PRO_SANDBOX and settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid'); u=User.objects.get(email=os.environ['FIXTURE_EMAIL']); u.onboarded=True; u.save(update_fields=['onboarded']); assert Tutor.objects.filter(user=u).update(status='published',subjects=['Английский язык'],price=1500,durations=[60])==1");
    for(const channel of ['email','phone']){
      const issued=await page.request.post(api+'/tutor/profile/contacts',{headers,data:{action:'issue',channel,...(channel==='phone'?{phone:'+12025550183'}:{})}});
      expect(issued.status()).toBe(201);
      const challenge=(await issued.json()).challenge as string;
      const code=manage('preview_contact_code',challenge);
      expect(code).toMatch(/^\d{6}$/);
      const verified=await page.request.post(api+'/tutor/profile/contacts',{headers,data:{action:'verify',channel,challenge,code}});
      expect(verified.ok()).toBe(true);
    }
    const trial=await page.request.post(api+'/tutor/pro',{headers,data:{action:'trial',revision:0}});
    expect(trial.ok(),await trial.text()).toBe(true);
    const offer=await page.request.post(api+'/requests/'+first+'/responses',{headers,data:{price:1500,durationMin:60,message:'Предлагаю обсудить программу занятий.',slots:[]}});
    expect(offer.status(),await offer.text()).toBe(201);
    const offerId=(await offer.json()).id as string;
    await page.clock.install({time:Date.now()});
    let feedReads=0,mineReads=0;
    let hold:Promise<void>|undefined,failFeed=false,failMine=false;
    await page.route(api+'/requests?status=open',async route=>{feedReads++;await hold;if(failFeed){failFeed=false;return route.fulfill({status:503,json:{message:'Временная ошибка ленты'}});}return route.continue();});
    await page.route(api+'/me/responses',async route=>{mineReads++;await hold;if(failMine){failMine=false;return route.fulfill({status:503,json:{message:'Временная ошибка откликов'}});}return route.continue();});
    const writes:string[]=[];
    page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.includes('/requests'))writes.push(r.url());});
    await page.goto('/tutor/requests');
    const row=(id:string)=>page.locator(`[data-request-row="${id}"]`);
    const myOffer=page.getByRole('article').filter({hasText:label+' Первая заявка'});
    await expect(row(first)).toContainText('Вы откликнулись');
    const initialFeed=feedReads,initialMine=mineReads;
    const visibility=async(hidden:boolean)=>page.evaluate(hidden=>{
      Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
      document.dispatchEvent(new Event('visibilitychange'));
    },hidden);
    await visibility(true);
    const second=await publish(newStudent,label+' Новая заявка');
    const actualFeed=await page.request.get(api+'/requests?status=open');
    expect(actualFeed.ok()).toBe(true);
    expect((await actualFeed.json()).map((r:{id:string})=>r.id)).toContain(second);
    await page.clock.fastForward(120_000);
    expect(feedReads).toBe(initialFeed);expect(mineReads).toBe(initialMine);
    let deliver!:()=>void;hold=new Promise<void>(resolve=>{deliver=resolve;});
    try {
      await visibility(false);
      await expect.poll(()=>[feedReads,mineReads]).toEqual([initialFeed+1,initialMine+1]);
      // A repeated event and the visible timer cannot overlap either GET.
      await visibility(false);
      await page.clock.fastForward(60_000);
      expect([feedReads,mineReads]).toEqual([initialFeed+1,initialMine+1]);
    } finally {deliver();hold=undefined;}
    await expect(row(second)).toBeVisible();
    if(process.env.UX_EVIDENCE)await page.screenshot({path:process.env.UX_EVIDENCE+'/feed-'+info.project.name+'.png'});
    await expect(row(second).getByRole('button',{name:'Откликнуться'})).toBeEnabled();
    // Opening the offer intentionally pauses polling and keeps the unsent draft.
    await row(second).getByRole('button',{name:'Откликнуться'}).click();
    const modal=page.getByRole('dialog',{name:'Отклик на заявку'}),message=modal.getByRole('textbox',{name:'Сообщение ученику'});
    const draft='Предлагаю обсудить программу с учетом уровня ученика.';
    await message.fill(draft);
    const modalReads=[feedReads,mineReads];
    await visibility(true);
    const third=await publish(thirdStudent,label+' Заявка во время отклика');
    await page.clock.fastForward(120_000);await visibility(false);await page.clock.fastForward(60_000);
    expect([feedReads,mineReads]).toEqual(modalReads);
    await expect(message).toHaveValue(draft);await expect(modal.getByRole('button',{name:'Отправить',exact:true})).toBeEnabled();
    expect(writes).toEqual([]);
    await modal.getByRole('button',{name:'Закрыть',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Закрыть отклик?'})).toBeVisible();
    await page.getByRole('dialog',{name:'Закрыть отклик?'}).getByRole('button',{name:'Закрыть без сохранения',exact:true}).click();
    await expect(modal).toHaveCount(0);
    await page.clock.fastForward(60_000);
    await expect(row(third)).toBeVisible();
    expect([feedReads,mineReads]).toEqual([modalReads[0]+1,modalReads[1]+1]);

    // Even an open saved search must not lose partial criteria during refresh.
    const panel=page.locator('details').filter({has:page.getByText('Сохранённые поиски',{exact:true})});
    await panel.getByText('Сохранённые поиски',{exact:true}).click();
    await panel.getByLabel('Предмет поиска').selectOption('Английский язык');
    await panel.getByLabel('Бюджет ученика от, ₽').fill('800');
    await panel.getByLabel('Длительность занятия').selectOption('60');
    const savedReads=[feedReads,mineReads];
    const fourth=await publish(fourthStudent,label+' Заявка во время поиска');
    await visibility(false);await page.clock.fastForward(60_000);
    expect([feedReads,mineReads]).toEqual(savedReads);
    await expect(panel.getByLabel('Предмет поиска')).toHaveValue('Английский язык');
    await expect(panel.getByLabel('Бюджет ученика от, ₽')).toHaveValue('800');
    await expect(panel.getByLabel('Длительность занятия')).toHaveValue('60');
    await panel.getByText('Сохранённые поиски',{exact:true}).click();
    await page.clock.fastForward(60_000);
    await expect(row(fourth)).toBeVisible();
    expect([feedReads,mineReads]).toEqual([savedReads[0]+1,savedReads[1]+1]);

    // Visible scheduled refresh must show an actual student acceptance while
    // preserving the chosen My responses tab, without an automatic write.
    await page.getByRole('tab',{name:/Мои отклики/}).click();
    await expect(myOffer).toContainText('Отклик отправлен');
    const beforeAccept=[feedReads,mineReads];
    expect((await owner.post(api+'/requests/'+first+'/responses/'+offerId+'/accept',{headers,data:{}})).ok()).toBe(true);
    const current=await page.request.get(api+'/me/responses');
    expect((await current.json()).find((r:{id:string})=>r.id===offerId).status).toBe('accepted');
    await page.clock.fastForward(60_000);
    await expect(myOffer).toContainText('Ученик принял отклик');
    expect([feedReads,mineReads]).toEqual([beforeAccept[0]+1,beforeAccept[1]+1]);
    await expect(page.getByRole('tab',{name:/Мои отклики/})).toHaveAttribute('aria-selected','true');
    await expect(page).toHaveURL(url=>url.searchParams.get('view')==='mine');
    if(process.env.UX_EVIDENCE){await myOffer.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.UX_EVIDENCE+'/mine-'+info.project.name+'.png'});}

    // A failed refresh must not keep presenting stale response statuses or
    // allow the teacher to send another offer until their own replies re-read.
    failMine=true;const beforeMineFailure=mineReads;
    await page.clock.fastForward(60_000);
    await expect(page.getByRole('alert')).toContainText('Временная ошибка откликов');
    await expect(myOffer).toHaveCount(0);
    expect(mineReads).toBe(beforeMineFailure+1);
    await page.getByRole('tab',{name:'Новые заявки'}).click();
    await expect(row(fourth).getByRole('button',{name:'Откликнуться'})).toBeDisabled();
    await expect(page.getByText('Не удалось проверить ваши отклики.',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await expect(row(fourth).getByRole('button',{name:'Откликнуться'})).toBeEnabled();
    expect(mineReads).toBe(beforeMineFailure+2);

    // A closed request and a failing list read cannot look like an actionable
    // card; the failed list remains hidden through a delayed explicit retry.
    expect((await fourthStudent.post(api+'/requests/'+fourth+'/close',{headers,data:{}})).ok()).toBe(true);
    failFeed=true;const beforeFeedFailure=feedReads;
    await page.clock.fastForward(60_000);
    await expect(page.getByRole('alert')).toContainText('Временная ошибка ленты');
    await expect(row(fourth)).toHaveCount(0);
    expect(feedReads).toBe(beforeFeedFailure+1);
    let releaseRetry!:()=>void;hold=new Promise<void>(resolve=>{releaseRetry=resolve;});
    try {
      await page.getByRole('button',{name:'Повторить',exact:true}).click();
      await expect.poll(()=>feedReads).toBe(beforeFeedFailure+2);
      await expect(row(fourth)).toHaveCount(0);
    } finally {releaseRetry();hold=undefined;}
    await expect(row(third).getByRole('button',{name:'Откликнуться'})).toBeEnabled();
    await expect(row(fourth)).toHaveCount(0);
    expect(writes).toEqual([]);
    await expectNoHorizontalScroll(page);
  } finally {await Promise.all(actors.map(student=>student.dispose()));}
});

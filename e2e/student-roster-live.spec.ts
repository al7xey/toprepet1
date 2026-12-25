import {expect,test} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

test('Мои репетиторы обновляют доступность без потери истории и лишнего фокуса',async({page,request,baseURL},info)=>{
  const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Только временный синтетический Django');
  const headers={Origin:baseURL!};
  expect((await page.request.post(api+'/auth/login',{headers,data:{email:'olga@mail.ru',password:'demo'}})).ok()).toBe(true);
  expect((await request.post(api+'/auth/login',{headers,data:{email:'ekaterina@toprepet.ru',password:'demo'}})).ok()).toBe(true);
  const pause=async(paused:boolean)=>{
    const response=await request.put(api+'/tutor/profile/visibility',{headers,data:{paused}});expect(response.ok()).toBe(true);expect((await response.json()).paused).toBe(paused);
  };
  const actual=async()=>{
    const response=await page.request.get(api+'/me/tutors');expect(response.ok()).toBe(true);
    return (await response.json()).find((r:{tutorId:string})=>r.tutorId==='ekaterina-morozova');
  };
  await page.clock.install({time:Date.now()});
  let reads=0,hold:Promise<void>|undefined,failure:number|undefined;
  await page.route(api+'/me/tutors',async route=>{
    reads++;await hold;
    if(failure){const status=failure;failure=undefined;return route.fulfill({status,json:{message:status===403?'Нет доступа к списку':'Временная ошибка списка'}});}
    return route.continue();
  });
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&/\/(me\/tutors|conversations)$/.test(new URL(r.url()).pathname))writes.push(r.url());});
  await page.goto('/me/tutors');
  const card=page.getByRole('article').filter({hasText:'Екатерина Морозова'});
  const profile=card.getByRole('link',{name:'Анкета',exact:true});
  const write=card.getByRole('link',{name:'Написать',exact:true});
  const chat=card.getByRole('link',{name:'Открыть переписку',exact:true});
  await expect(profile).toBeVisible();await expect(write).toBeVisible();
  const current=await actual();expect(current.profileVisible).toBe(true);expect(current.conversationId).toBe('c-1');
  const visibility=async(hidden:boolean)=>page.evaluate(hidden=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  // The actual profile button remembers the roster history entry. Returning
  // restores focus only once, even though future polling returns a new array.
  await profile.press('Enter');
  await expect(page.getByRole('heading',{name:'Екатерина Морозова',exact:true})).toBeVisible();
  await page.getByRole('button',{name:(page.viewportSize()?.width??1440)<=760?'Назад':'К моим репетиторам',exact:true}).press('Enter');
  await expect(page).toHaveURL(/\/me\/tutors\/?$/);
  await expect(profile).toBeFocused();await expect(profile).toBeInViewport();
  await page.keyboard.press('Shift+Tab');await expect(write).toBeFocused();
  await write.blur();
  const scroll=await page.evaluate(()=>Math.max(0,Math.min(40,document.documentElement.scrollHeight-window.innerHeight)));
  await page.evaluate(top=>window.scrollTo({top,behavior:'instant'}),scroll);
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(scroll);
  expect(await page.evaluate(()=>document.activeElement===document.body)).toBe(true);
  const before=reads;
  try {
    await visibility(true);await pause(true);
    expect((await actual()).profileVisible).toBe(false);expect((await actual()).conversationId).toBe('c-1');
    await page.clock.fastForward(120_000);expect(reads).toBe(before);
    let deliver!:()=>void;hold=new Promise<void>(resolve=>{deliver=resolve;});
    try {
      await visibility(false);await expect.poll(()=>reads).toBe(before+1);
      await visibility(false);await page.clock.fastForward(60_000);expect(reads).toBe(before+1);
    } finally {deliver();hold=undefined;}
    await expect(profile).toHaveCount(0);await expect(write).toHaveCount(0);
    await expect(chat).toHaveAttribute('href','/me/chats/c-1');
    await expect(card).toContainText('Анкета сейчас недоступна');
    expect(await page.evaluate(()=>document.activeElement===document.body)).toBe(true);
    expect(Math.abs(await page.evaluate(()=>window.scrollY)-scroll)).toBeLessThanOrEqual(2);
    if(process.env.UX_EVIDENCE){await chat.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.UX_EVIDENCE+'/roster-'+info.project.name+'.png'});}


    // A real resumption while the list is visible is picked up by its next
    // timer without requiring reload or a new conversation.
    const beforeResume=reads;
    await pause(false);expect((await actual()).profileVisible).toBe(true);
    await page.clock.fastForward(60_000);
    await expect(profile).toBeVisible();await expect(write).toBeVisible();
    expect(reads).toBe(beforeResume+1);

    // A temporary failure cannot pass the last known public links as valid.
    await pause(true);failure=503;const beforeFailure=reads;
    await page.clock.fastForward(60_000);
    await expect(page.getByRole('alert')).toContainText('Временная ошибка списка');
    await expect(card).toContainText('Последний урок');
    await expect(card).toContainText('Проведено уроков');
    await expect(card).toContainText('Доступность анкеты не проверена');
    await expect(profile).toHaveCount(0);await expect(write).toHaveCount(0);
    await expect(chat).toHaveAttribute('href','/me/chats/c-1');
    expect(reads).toBe(beforeFailure+1);
    await visibility(false);await page.clock.fastForward(60_000);
    expect(reads).toBe(beforeFailure+1);
    let retryDone!:()=>void;hold=new Promise<void>(resolve=>{retryDone=resolve;});
    try {
      await page.getByRole('button',{name:'Повторить',exact:true}).click();
      await expect.poll(()=>reads).toBe(beforeFailure+2);
      await expect(profile).toHaveCount(0);await expect(chat).toHaveAttribute('href','/me/chats/c-1');
      await expect(card).toContainText('Доступность анкеты не проверена');
    } finally {retryDone();hold=undefined;}
    await expect(card).toContainText('Анкета сейчас недоступна');

    // A confirmed denial must remove the entire stale private card, and a
    // subsequent transient retry must never resurrect the denied snapshot.
    failure=403;const beforeDenied=reads;
    await page.clock.fastForward(60_000);
    await expect(page.getByRole('alert')).toContainText('Нет доступа к списку');
    await expect(card).toHaveCount(0);expect(reads).toBe(beforeDenied+1);
    failure=503;await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('Временная ошибка списка');
    await expect(card).toHaveCount(0);expect(reads).toBe(beforeDenied+2);
    await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await expect(card).toContainText('Анкета сейчас недоступна');
    await expect(chat).toHaveAttribute('href','/me/chats/c-1');
    expect(reads).toBe(beforeDenied+3);
    // Exercise the existing conversation last; a route transition must not
    // be interleaved with the virtual-clock measurement of the same open list.
    await chat.press('Enter');await expect(page).toHaveURL(/\/me\/chats\/c-1$/);
    await expect(page.locator('.tg-main')).toContainText('Отлично, тогда до четверга!');
    await expect(page.locator('.tg-head a[href*="/teachers/"]')).toHaveCount(0);
    await page.getByRole('link',{name:'К моим репетиторам',exact:true}).click();
    await expect(chat).toBeVisible();
    expect(writes).toEqual([]);await expectNoHorizontalScroll(page);
  } finally {await pause(false);}
});

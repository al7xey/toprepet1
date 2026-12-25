import {randomBytes,randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import type {Notification} from '../frontend/src/new-design/api/types';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {expectNoHorizontalScroll} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [320,390]) for(const role of ['student','tutor'] as const) test(`Живой список уведомлений · ${role} · ${width}`,async({page,request,baseURL,browserName})=>{
  const api=process.env.E2E_API_URL!;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(api??'')||!local.test(baseURL??''),'Only isolated synthetic local Django');
  await page.setViewportSize({width,height:844});
  const headers={Origin:baseURL!}, student=role==='student'?page.request:request, tutor=role==='tutor'?page.request:request;
  const signup=await student.post(api+'/auth/signup',{headers,data:{email:randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url'),role:'student',name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  expect((await tutor.post(api+'/auth/login',{headers,data:{email:'ekaterina@toprepet.ru',password:'demo'}})).ok()).toBeTruthy();
  const chat=await student.post(api+'/conversations',{headers,data:{tutorId:'ekaterina-morozova'}});
  expect(chat.ok()).toBeTruthy();
  const id=(await chat.json()).id as string;
  if(role==='student') expect((await student.post(api+'/conversations/'+id+'/messages',{headers,data:{text:'Синтетическое знакомство перед проверкой уведомлений'}})).status()).toBe(201);
  const peer=role==='student'?tutor:student, prefix=role==='student'?'/me':'/tutor';
  const noticeText='Новое сообщение для открытого списка '+randomUUID().slice(0,8);
  await page.clock.install({time:new Date()});
  const initial=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/me/notifications');
  await page.goto(prefix+'/notifications');
  expect((await initial).ok()).toBeTruthy();
  await expect(page.getByRole('heading',{name:'Уведомления',exact:true})).toBeVisible();
  await expect(page.locator('.mr-notice-list').or(page.getByText('Пока тихо',{exact:true}))).toBeVisible();
  const row=page.locator('a.mr-note-row').filter({hasText:noticeText});
  await expect(row).toHaveCount(0);
  let reads=0,writes=0,hold:Promise<void>|null=null;
  page.on('request',req=>{
    const route=new URL(req.url()).pathname;
    if(route==='/me/notifications'&&req.method()==='GET')reads++;
    if(route.startsWith('/me/notifications')&&req.method()==='POST')writes++;
  });
  await page.route(api+'/me/notifications',async route=>{
    if(route.request().method()==='GET'&&hold)await hold;
    await route.continue();
  });
  const visibility=async(state:'hidden'|'visible')=>page.evaluate(value=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },state);
  await visibility('hidden');await page.clock.fastForward(120000);
  expect(reads).toBe(0);
  expect((await peer.post(api+'/conversations/'+id+'/messages',{headers,data:{text:noticeText}})).status()).toBe(201);
  const actual:Notification[]=await(await page.request.get(api+'/me/notifications')).json();
  expect(actual.some(n=>n.text.includes(noticeText)&&!n.read)).toBeTruthy();
  const badge=page.locator('.trk-app-hdr [aria-label="Уведомления"]');
  let release!:()=>void;
  hold=new Promise<void>(resolve=>{release=resolve;});
  try {
    await visibility('visible');
    if(process.env.NOTICE_LIVE_PHASE!=='before')await expect.poll(()=>reads).toBe(1);
    await page.clock.fastForward(60000);
    if(process.env.NOTICE_LIVE_PHASE==='before'&&process.env.NOTICE_LIVE_PROOF)await page.screenshot({path:`${process.env.NOTICE_LIVE_PROOF}/notice-${role}-${width}-${browserName}.png`,animations:'disabled'});
    expect(reads).toBe(1);expect(writes).toBe(0);
  } finally {release();hold=null;}
  await expect(row).toBeVisible();
  await expect(row.locator('.trk-note-dot')).toHaveCount(1);
  await expect(badge).toHaveAttribute('data-unread',String(actual.filter(n=>!n.read).length));
  expect(writes).toBe(0);
  if(process.env.NOTICE_LIVE_PROOF&&process.env.NOTICE_LIVE_PHASE!=='before')await page.screenshot({path:`${process.env.NOTICE_LIVE_PROOF}/notice-${role}-${width}-${browserName}.png`,animations:'disabled'});

  let finishWrite!:()=>void;
  const waitingWrite=new Promise<void>(resolve=>{finishWrite=resolve;});
  await page.route(api+'/me/notifications/read',async route=>{await waitingWrite;await route.continue();});
  const bulk=page.getByRole('button',{name:'Прочитать все',exact:true});
  await bulk.click();
  await expect(bulk).toBeDisabled();
  try {
    await page.clock.fastForward(60000);
    expect(reads).toBe(1);expect(writes).toBe(1);
  } finally {finishWrite();}
  await expect(row.locator('.trk-note-dot')).toHaveCount(0);
  await expect(badge).toHaveAttribute('data-unread','0');
  expect(reads).toBe(2);expect(writes).toBe(1);
  // A second real conversation notice arrives while the page remains visible.
  // Read the synthetic conversation directly so the normal first-unread notice is emitted.
  expect((await page.request.post(api+'/conversations/'+id+'/read',{headers,data:{}})).ok()).toBeTruthy();
  const nextText='Следующее уведомление '+randomUUID().slice(0,8);
  expect((await peer.post(api+'/conversations/'+id+'/messages',{headers,data:{text:nextText}})).status()).toBe(201);
  const next=page.locator('a.mr-note-row').filter({hasText:nextText});
  await expect(next).toHaveCount(0);
  await page.clock.fastForward(60000);
  await expect(next).toBeVisible();
  await expect(next.locator('.trk-note-dot')).toHaveCount(1);
  await expect(badge).toHaveAttribute('data-unread','1');
  expect(reads).toBe(3);expect(writes).toBe(1);
  await expectNoHorizontalScroll(page);
});

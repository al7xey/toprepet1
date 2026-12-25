import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect, test, type Page} from '@playwright/test';
import {expectNoHorizontalScroll, login} from './helpers';

const local = /^http:\/\/127\.0\.0\.1:\d+$/;
async function openReport(page:Page, baseURL?:string) {
  const stage = process.env.E2E_JOURNEY_TEST_DIR, api = process.env.E2E_API_URL;
  test.skip(!stage || !local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только синтетические записи изолированного локального Django');
  // A fresh lesson for every browser; requests below use the ordinary UI and API.
  const lesson = execFileSync(process.env.E2E_JOURNEY_PYTHON ?? path.resolve('.venv/bin/python'), [path.resolve('backend/manage.py'), 'shell', '-v0', '-c', [
    'from django.conf import settings', 'from django.utils import timezone', 'from datetime import timedelta', 'from lessons.models import Lesson',
    'assert settings._LOCAL_AI_PREVIEW', "seed=Lesson.objects.get(pk='l-7')",
    "print(Lesson.objects.create(tutor=seed.tutor,student=seed.student,kind='regular',subject='Математика',start=timezone.now()-timedelta(hours=1),duration_min=60,status='completed').pk)",
  ].join(';')], {cwd:stage, env:{HOME:process.env.HOME,PATH:process.env.PATH,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3'},encoding:'utf8'}).trim();
  expect(lesson).toMatch(/^l-[a-f0-9]+$/);
  await login(page,'student');
  await page.goto('/me/lessons/'+lesson);
  await page.getByRole('link',{name:'Сообщить о проблеме'}).click();
  const reason='Не получилось подключиться', text='Синтетическое занятие: участники не смогли подключиться.';
  await page.getByText(reason,{exact:true}).click();
  await page.getByRole('textbox',{name:'Подробности'}).fill(text);
  return {api:api!,lesson,reason,text};
}

test('Если ответ потерялся после отправки обращения, ученик видит сохраненный спор, без повторного POST', async ({page, baseURL}, info) => {
  const {api,lesson,text}=await openReport(page,baseURL);
  let posts=0, savedId='';
  await page.route(api+'/lessons/'+lesson+'/problem', async route=>{
    posts++;
    const response=await route.fetch();
    expect(response.ok()).toBe(true);
    savedId=(await response.json()).id;
    // Django has accepted the write; only its response is lost on the way back.
    await route.abort('failed');
  });
  await page.getByRole('button',{name:'Отправить обращение'}).click();
  await expect.poll(()=>savedId).toMatch(/^dp-/);
  await expect(page).toHaveURL(new RegExp('/me/disputes/'+savedId+'$'));
  await expect(page.getByRole('heading',{name:'Спор по уроку'})).toBeVisible();
  await expect(page.getByText(text,{exact:true})).toBeVisible();
  expect(posts).toBe(1);
  const stored=await page.request.get(api+'/lessons/'+lesson);
  expect((await stored.json()).disputeId).toBe(savedId);
  await expectNoHorizontalScroll(page);
  if(process.env.PROBLEM_EVIDENCE && info.project.name==='chromium') await page.screenshot({path:process.env.PROBLEM_EVIDENCE});
});

test('До сохранения сбой сети не стирает текст и не создает обращение',async({page,baseURL})=>{
  const {api,lesson,text}=await openReport(page,baseURL);
  let posts=0;
  await page.route(api+'/lessons/'+lesson+'/problem',route=>{posts++;return route.abort('failed');});
  await page.getByRole('button',{name:'Отправить обращение'}).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Подробности'})).toHaveValue(text);
  expect((await (await page.request.get(api+'/lessons/'+lesson)).json()).disputeId).toBeFalsy();
  expect(posts).toBe(1);
});

test('Отличающееся обращение из другой вкладки не выдается за отправку текущего текста',async({page,baseURL})=>{
  const {api,lesson}=await openReport(page,baseURL);
  const oldText='Первое синтетическое обращение, созданное в другой вкладке';
  const first=await page.request.post(api+'/lessons/'+lesson+'/problem',{headers:{Origin:baseURL!},data:{reason:'Другое',text:oldText}});
  expect(first.ok()).toBe(true);
  const saved=await first.json();
  const next=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===api+'/lessons/'+lesson+'/problem');
  await page.getByRole('button',{name:'Отправить обращение'}).click();
  expect((await next).status()).toBe(409);
  await expect(page.getByText('По этому уроку уже открыто другое обращение. Ваш текст не отправлен.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Отправить обращение'})).toHaveCount(0);
  await page.getByRole('link',{name:'Открыть спор'}).click();
  await expect(page).toHaveURL(new RegExp('/me/disputes/'+saved.id+'$'));
  await expect(page.getByText(oldText,{exact:true})).toBeVisible();
});

for (const persisted of [true,false]) test(persisted ? 'Отправляемое обращение нельзя ошибочно отменить после сохранения' : 'После сетевого отказа отмена и черновик снова доступны',async({page,baseURL},info)=>{
  const {api,lesson,text}=await openReport(page,baseURL);
  let posts=0, savedId='',release!:()=>void,requestReady!:()=>void;
  const gate=new Promise<void>(r=>{release=r;}), ready=new Promise<void>(r=>{requestReady=r;});
  await page.route(api+'/lessons/'+lesson+'/problem',async route=>{
    posts++;
    if(persisted){
      const response=await route.fetch();
      expect(response.status()).toBe(201);
      savedId=(await response.json()).id;requestReady();await gate;
      await route.fulfill({response});
    }else{
      requestReady();await gate;await route.abort('failed');
    }
  });
  const button=page.getByRole('button',{name:'Отправить обращение'});
  await button.click();await ready;
  try{
    await expect(button).toBeDisabled();
    await expect(page.getByText('Отправляем обращение…',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Отмена',exact:true})).toBeDisabled();
    await expect(page.getByRole('link',{name:'Отмена',exact:true})).toHaveCount(0);
    for(const choice of ['Репетитор не пришёл','Не получилось подключиться','Урок прошёл не так, как договаривались','Другое'])
      await expect(page.getByRole('button',{name:choice,exact:true})).toBeDisabled();
    await expect(page.getByRole('textbox',{name:'Подробности'})).toHaveAttribute('readonly','');
    await expect(page.getByRole('textbox',{name:'Подробности'})).toHaveValue(text);
    expect(posts).toBe(1);
    if(persisted&&info.project.name==='chromium'&&process.env.PENDING_REPORT_CAPTURE){
      await page.getByRole('button',{name:'Отмена',exact:true}).scrollIntoViewIfNeeded();
      await page.screenshot({path:process.env.PENDING_REPORT_CAPTURE,animations:'disabled'});
    }
  }finally{release();}
  if(persisted){
    await expect(page).toHaveURL(new RegExp('/me/disputes/'+savedId+'$'));
    await expect(page.getByText(text,{exact:true})).toBeVisible();
    expect((await (await page.request.get(api+'/lessons/'+lesson)).json()).disputeId).toBe(savedId);
  }else{
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('Отправляем обращение…',{exact:true})).toHaveCount(0);
    await expect(button).toBeEnabled();
    await expect(page.getByRole('link',{name:'Отмена'})).toBeEnabled();
    await expect(page.getByRole('textbox',{name:'Подробности'})).toBeEditable();
    await expect(page.getByRole('textbox',{name:'Подробности'})).toHaveValue(text);
    expect((await (await page.request.get(api+'/lessons/'+lesson)).json()).disputeId).toBeFalsy();
    await page.getByRole('link',{name:'Отмена'}).click();await expect(page).toHaveURL(new RegExp('/me/lessons/'+lesson+'$'));
  }
  expect(posts).toBe(1);
});

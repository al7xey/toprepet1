import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

for (const width of [320,390]) {
  test(`Plus preference fields and panel disclosures use the common kit at ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    const local=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(api??'')||!local.test(baseURL??''),'Private Django preview only');
    await page.setViewportSize({width,height:844});
    const email=randomUUID()+'@example.invalid',headers={Origin:baseURL!};
    expect((await page.request.post(api+'/auth/signup',{headers,data:{role:'student',email,password:randomBytes(32).toString('base64url'),name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
    await page.goto('/me/practice');
    const subjects=page.locator('summary').filter({hasText:'Доступные предметы'});
    await expect(subjects).toHaveCSS('list-style-type','none');
    await expect(subjects.locator('svg')).toHaveCount(1);
    await subjects.press('Enter');
    await expect(subjects.locator('..')).toHaveAttribute('open','');
    await page.getByRole('button',{name:'Попробовать Plus',exact:true}).click();
    const field=page.getByLabel('Моя цель',{exact:true});
    await expect(field).toBeVisible();
    const fields=[field,page.getByLabel('Дата цели',{exact:true}),page.getByLabel('Минут в день',{exact:true})];
    const boxes=[];
    for (const input of fields) {
      await expect(input).toHaveClass('trk-input');
      const box=input.locator('..');
      await expect(box).toHaveClass(/trk-input-box/);
      const geometry=await box.boundingBox();
      expect(geometry!.height).toBeGreaterThanOrEqual(44);
      expect(geometry!.x).toBeGreaterThanOrEqual(0);
      expect(geometry!.x+geometry!.width).toBeLessThanOrEqual(width+1);
      boxes.push(geometry!);
    }
    expect(Math.max(...boxes.map(r=>r.width))-Math.min(...boxes.map(r=>r.width))).toBeLessThan(1.5);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });

  test(`Pro recruiting modes share glass and the kit date input at ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR;
    const local=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Private Django preview only');
    await page.setViewportSize({width,height:844});
    const email=randomUUID()+'@example.invalid',headers={Origin:baseURL!};
    expect((await page.request.post(api+'/auth/signup',{headers,data:{role:'tutor',email,password:randomBytes(32).toString('base64url'),name:'Преподаватель стенда',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
    execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
      "import os;from django.conf import settings;from tutors.models import Tutor;assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');Tutor.objects.filter(user__email=os.environ['FIXTURE_EMAIL']).update(status='published')"],
      {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
    await page.goto('/tutor/finance');
    const control=page.locator('.p-recruiting-switch');
    await expect(control).toHaveCSS('background-image',/linear-gradient/);
    await expect(control).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(control).toHaveCSS('backdrop-filter',/blur/);
    const buttons=control.locator('button[data-choice]');
    await expect(buttons).toHaveCount(3);
    const geometry=await buttons.evaluateAll(els=>els.map(e=>{
      const r=e.getBoundingClientRect();return {w:r.width,h:r.height,y:r.y,clip:e.scrollWidth-e.clientWidth};
    }));
    expect(Math.max(...geometry.map(r=>r.w))-Math.min(...geometry.map(r=>r.w))).toBeLessThan(1.5);
    for(const g of geometry){expect(g.h).toBeGreaterThanOrEqual(44);expect(g.clip).toBeLessThanOrEqual(0);}
    const closed=control.getByRole('button',{name:'Набор закрыт'});
    await closed.click();await expect(closed).toHaveAttribute('aria-pressed','true');
    const day=page.getByLabel('Напомнить о наборе (МСК)',{exact:true});
    await expect(day).toHaveClass('trk-input');
    await expect(day.locator('..')).toHaveClass(/trk-input-box/);
    expect((await day.locator('..').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const next=new Date(Date.now()+86400000*5).toISOString().slice(0,10);
    await day.fill(next);
    // Native date editors commit on leaving the calendar/text control.
    await day.press('Tab');
    const save=page.getByRole('button',{name:'Сохранить дату',exact:true});
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeEnabled();
    const saved=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/tutor/pro'&&r.request().postDataJSON().action==='returnDate');
    await save.click();
    expect((await saved).status()).toBe(200);
    await expect(day).toHaveValue(next);
    await page.reload();await expect(day).toHaveValue(next);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

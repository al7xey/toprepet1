import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

for(const width of [320,390]) test(`Совпадения сохранённого поиска различимы и показывают только доступные заявки · ${width}`,async({page,baseURL,browserName})=>{
  const api=process.env.E2E_API_URL, dir=process.env.E2E_JOURNEY_TEST_DIR, local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Only isolated synthetic local Django');
  await page.setViewportSize({width,height:844});
  const fixture=execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',`import json
from uuid import uuid4
from datetime import timedelta
from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from requests_board.models import StudyRequest
from learning.models import PracticePlan
assert settings._LOCAL_AI_PREVIEW and settings.PLUS_PREVIEW
now=timezone.now()
def actor():
    return get_user_model().objects.create_user(str(uuid4())+'@example.invalid',role='student',name='Synthetic private marker')
def row(student, budget, minutes, days, **kw):
    return StudyRequest.objects.create(student=student,subject='Английский язык',subjects=['Английский язык'],goal='Синтетическая задача',description='Synthetic private marker +7 900 000 00 01',budget_max=budget,budget_duration_min=minutes,expires_at=now+timedelta(days=days),**kw)
owner=actor()
a=row(owner,1200,45,2,budget_min=800)
b=row(actor(),2000,60,4,strict_budget=True)
paused=row(owner,9999,60,3)
unknown=row(actor(),None,90,3)
legacy=row(actor(),1500,None,1)
PracticePlan.objects.create(student=owner,paid_end=now-timedelta(days=1),preferred_request=a.pk)
print(json.dumps({'a':a.pk,'b':b.pk,'paused':paused.pk,'unknown':unknown.pk,'legacy':legacy.pk}))
`],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3'},encoding:'utf8'});
  const ids=JSON.parse(fixture.trim().split('\n').at(-1)!);
  await login(page,'tutor');
  await page.goto('/tutor/requests');
  const panel=page.locator('details').filter({has:page.getByText('Сохранённые поиски',{exact:true})});
  await panel.getByText('Сохранённые поиски',{exact:true}).click();
  await panel.getByLabel('Предмет поиска').selectOption('Английский язык');
  const saved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===api+'/tutor/saved-searches');
  await panel.getByRole('button',{name:'Сохранить поиск',exact:true}).click();
  const response=await saved;
  expect(response.ok()).toBe(true);
  const a=panel.locator(`a[href="/tutor/requests/${ids.a}"]`), b=panel.locator(`a[href="/tutor/requests/${ids.b}"]`);
  await expect(a).toBeVisible();
  await expect(b).toBeVisible();
  await a.scrollIntoViewIfNeeded();
  const proof=process.env.SAVED_MATCH_PROOF;
  if(proof) await page.screenshot({path:`${proof}/saved-match-${width}-${browserName}.png`,animations:'disabled'});
  await expect(a).toContainText(/от 800\s*₽ до 1\s*200\s*₽ за 45 мин/);
  await expect(b).toContainText(/строго до 2\s*000\s*₽ за 60 мин/);
  await expect(panel.locator(`a[href="/tutor/requests/${ids.unknown}"]`)).toContainText('Бюджет не указан · 90 мин');
  await expect(panel.locator(`a[href="/tutor/requests/${ids.legacy}"]`)).toContainText(/до 1\s*500\s*₽ · длительность не указана/);
  await expect(a.getByText(/До .*МСК/)).toBeVisible();
  await expect(b.getByText(/До .*МСК/)).toBeVisible();
  await expect(panel.locator(`a[href="/tutor/requests/${ids.paused}"]`)).toHaveCount(0);
  const body=await response.json();
  const match=body.matches.find((x:{id:string})=>x.id===ids.a);
  expect(Object.keys(match).sort()).toEqual(['budgetDurationMin','budgetMax','budgetMin','expiresAt','id','strictBudget','subject'].sort());
  expect(match).toMatchObject({budgetDurationMin:45,budgetMin:800,budgetMax:1200,strictBudget:false});
  expect(body.matches.some((x:{id:string})=>x.id===ids.paused)).toBe(false);
  expect(JSON.stringify(body.matches)).not.toContain('Synthetic private marker');
  expect(JSON.stringify(body.matches)).not.toContain('+7 900');
  await expectNoHorizontalScroll(page);
  await a.click();
  await expect(page).toHaveURL(new RegExp('/tutor/requests/'+ids.a+'/?$'));
});

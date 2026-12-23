import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {test,expect} from '@playwright/test';
test('Строго 45 минут онлайн до 900 ₽: от фильтра до регистрации на реально предложенное время',async({page,baseURL})=>{
 const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
 test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Изолированные данные');
 const code=randomUUID().slice(0,8);
 execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',`import os
from accounts.models import User
from tutors.models import Tutor
from django.conf import settings
assert settings._LOCAL_AI_PREVIEW
for i,(dur,price,mode) in enumerate([([45,60],1200,'both'),([60],900,'online'),([45],1201,'online'),([45],1000,'in_person')]):
 u=User.objects.create_user(os.environ['CODE']+str(i)+'@example.invalid',role='tutor');Tutor.objects.create(user=u,name='Преподаватель '+str(i),status='published',subjects=['Физика'],headline=os.environ['CODE'],durations=dur,price=price,lesson_format=mode,week=[{'weekday':d,'intervals':[{'from':'09:00','to':'18:00'}]} for d in range(1,8)])`],
 {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',CODE:code}});
 await page.goto('/teachers/?query='+code);
 const cards=page.locator('a[data-tutor-id]');await expect(cards).toHaveCount(4);
 await page.getByRole('button',{name:/^Фильтры/}).first().click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Формат занятий').selectOption('online');await dialog.getByLabel('Длительность занятия').selectOption('45');
 await dialog.getByLabel('Максимум за 45 мин, ₽').fill('900');await dialog.getByRole('button',{name:'Применить'}).click();
 await expect(cards).toHaveCount(1);await expect(cards.first()).toContainText(/900\s*₽\s*за 45/);
 await cards.first().click();await expect(page.locator('.profile-fee')).toContainText(/900\s*₽\s*за 45/);
 await page.getByRole('button',{name:'Расписание',exact:true}).click();await page.locator('button.slot:enabled').first().click();
 const link=page.getByRole('link',{name:'Записаться на урок',exact:true});expect(new URL((await link.getAttribute('href'))!,baseURL).searchParams.get('durationMin')).toBe('45');
 await link.click();await expect(page).toHaveURL(/\/login/);
 const next=new URL(new URL(page.url()).searchParams.get('next')!,baseURL);
 expect(next.searchParams.get('durationMin')).toBe('45');
 const created=await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email:randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url'),name:'Ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}});
 expect(created.status()).toBe(201);await page.goto(next.pathname+next.search);
 await expect(page.locator('.trk-total b')).toHaveText(/900\s*₽/);await expect(page.getByLabel('Длительность занятия')).toHaveValue('45');
});

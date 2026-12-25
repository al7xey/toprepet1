import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

for(const price of [500,0]) test('Запись с реальным расписанием и итоговой ценой '+price,async({page,baseURL})=>{
 const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
 test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Только локальные искусственные участники');
 const email=randomUUID()+'@example.invalid',headers={Origin:baseURL!};
 const created=await page.request.post(api+'/auth/signup',{headers,data:{email,password:randomBytes(32).toString('base64url'),name:'Ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}});
 expect(created.status()).toBe(201);
 const manage=(script:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',script],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FEE:String(price),MAIL:email},encoding:'utf8'}).trim().split('\n').at(-1)!;
 const id=manage(`import os
from django.conf import settings
from accounts.models import User
from tutors.models import Tutor
assert settings._LOCAL_AI_PREVIEW and settings.DIRECT_LESSON_PAYMENTS
owner=User.objects.create_user('teacher-'+os.environ['MAIL'],role='tutor')
print(Tutor.objects.create(user=owner,status='published',name='Преподаватель математики',subjects=['Математика'],headline=os.environ['MAIL'].split('@')[0],price=int(os.environ['FEE']),durations=[60],week=[{'weekday':i,'intervals':[{'from':'09:00','to':'18:00'}]} for i in range(1,8)]).pk)`);
 const ledger=()=>manage('from payments.models import PaymentRecord,ProReceipt,PreviewSubscriptionOrder;print(PaymentRecord.objects.count(),ProReceipt.objects.count(),PreviewSubscriptionOrder.objects.count())');
 const before=ledger(),label=price===0?'Бесплатно':/500\s*₽/;
 await page.goto('/teachers/?'+new URLSearchParams({query:email.split('@')[0]}));
 const card=page.locator('a[data-tutor-id="'+id+'"]');await expect(card.locator('.trh-price')).toContainText(label);await card.click();
 await expect(page.locator('.profile-fee b')).toHaveText(label);
 await page.getByRole('button',{name:'Расписание',exact:true}).click();await page.locator('button.slot:enabled').first().click();
 await page.getByRole('link',{name:'Записаться на урок',exact:true}).click();
 await expect(page.locator('.trk-total b')).toHaveText(label);
 if(price===0)await expect(page.getByText('Оплата напрямую репетитору.',{exact:false})).toHaveCount(0);
 await page.getByText('Согласен(на) с правилами отмены и переноса').click();await page.getByRole('button',{name:'Записаться',exact:true}).click();
 await expect(page).toHaveURL(/\/done\?lesson=/);await expect(page.getByRole('main')).toContainText(label);
 const lesson=new URL(page.url()).searchParams.get('lesson');await page.reload();
 // Confirm that the completed booking is really restored, not just that
 // the document load event fired while the page is still hydrating.
 await expect(page.getByRole('main')).toContainText(label);
 const open=page.getByRole('link',{name:'Открыть запись',exact:true});
 await expect(open).toHaveAttribute('href','/me/lessons/'+lesson);
 await open.click();await expect(page).toHaveURL(new RegExp('/me/lessons/'+lesson+'/?$'));
 await expect(page.getByRole('main')).toContainText(label);
 if(price===0)await expect(page.getByText('Напрямую репетитору',{exact:true})).toHaveCount(0);
 const rows=await(await page.request.get(api+'/me/lessons?scope=upcoming')).json();
 expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({id:lesson,status:'confirmed',kind:'regular',price});
 expect(ledger()).toBe(before);
});

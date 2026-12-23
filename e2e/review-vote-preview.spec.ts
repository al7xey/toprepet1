import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect,test} from '@playwright/test';

test('Три старые публикации двух авторов остаются на месте, один человек даёт один голос',async({page,baseURL})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Только временная БД');
  const env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',CODE:randomUUID()};
  const manage=(...args:string[])=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),...args],{cwd:dir,env,encoding:'utf8'}).trim().split('\n').at(-1)!;
  const id=manage('shell','-c',`import os
from django.conf import settings
from django.utils import timezone
from accounts.models import User
from tutors.models import Tutor
from chats.models import Conversation
from reviews.models import Review
from lessons.models import Lesson
assert settings._LOCAL_AI_PREVIEW
def person(s,r):
 return User.objects.create_user(os.environ['CODE']+s+'@example.invalid',role=r)
a=person('one','student');b=person('two','student');t=Tutor.objects.create(user=person('teacher','tutor'),name='Учебная анкета',status='published',subjects=['Математика'],rating=4.0,reviews_count=3)
for rating,note in [(5,'Первое наблюдение'),(2,'Поздняя оценка')]:
 l=Lesson.objects.create(tutor=t,student=a,subject='Учебная тема',kind='regular',duration_min=60,start=timezone.now(),status='completed')
 Review.objects.create(lesson=l,tutor=t,author_name='Одинаковое имя',rating=rating,text=note,status='published',reply='Ответ на '+note)
c=Conversation.objects.create(tutor=t,student=b)
Review.objects.create(conversation=c,tutor=t,author_name='Одинаковое имя',rating=5,text='Переписывались',status='published')
print(t.pk)`);
  expect(JSON.parse(manage('preview_review_votes')).mode).toBe('dry-run');
  expect((await(await page.request.get(api+'/tutors/'+id)).json()).rating).toBe(4);
  expect(JSON.parse(manage('preview_review_votes','--apply-local')).changed).toBe(1);
  await page.goto('/teachers/'+id+'/');
  const reviews=page.locator('#profile-reviews');await expect(reviews).toContainText(/3,5 из 5/);
  await expect(reviews).toContainText('2 голоса');await expect(reviews.getByText('Предыдущий отзыв автора · без повторного голоса')).toHaveCount(1);
  await expect(reviews.getByText('Ответ на Первое наблюдение',{exact:true})).toBeVisible();
  const chat=reviews.locator('article').filter({hasText:'Переписывались'});await expect(chat).toContainText('Общались на TopRepet');
  await expect(reviews.locator('article')).toHaveCount(3);expect(JSON.parse(manage('preview_review_votes','--apply-local')).changed).toBe(0);
});

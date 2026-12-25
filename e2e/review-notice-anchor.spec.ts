import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll } from './helpers';

test('уведомления об отзыве и ответе показывают опубликованный отзыв, а не начало анкеты', async ({page,baseURL,browserName},info) => {
  const dir=process.env.E2E_JOURNEY_TEST_DIR, api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Только отдельная локальная тестовая БД');
  const email=randomUUID()+'@example.invalid';
  const headers={Origin:baseURL!};
  const signup=await page.request.post(api+'/auth/signup',{headers,data:{email,role:'student',password:randomBytes(32).toString('base64url'),name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  const manage=(code:string,reviewId='')=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os; from django.conf import settings; from django.utils import timezone; from datetime import timedelta',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid'); email=os.environ['FIXTURE_EMAIL']",
    code,
  ].join('; ')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email,FIXTURE_REVIEW:reviewId},encoding:'utf8'}).trim().split('\n').at(-1)!;
  const lesson=manage("from accounts.models import User; from lessons.models import Lesson; from tutors.models import Tutor; u=User.objects.get(email=email); t=Tutor.objects.get(pk='ekaterina-morozova'); print(Lesson.objects.create(student=u,tutor=t,kind='regular',subject='Английский язык',start=timezone.now()-timedelta(days=5),duration_min=60,status='completed').pk)");
  const text='После занятия стало понятнее, как строить английские предложения.';
  const reply='Рада, что разобрались с темой. На следующем занятии закрепим навык.';
  const created=await page.request.post(api+'/lessons/'+lesson+'/review',{headers,data:{rating:5,text}});
  expect(created.status()).toBe(201);
  const review=(await created.json()).id as string;
  manage("from accounts.models import User; from reviews.services import moderate; moderate(os.environ['FIXTURE_REVIEW'],True,actor=User.objects.get(pk='u-admin'))",review);
  const profile='/teachers/ekaterina-morozova';
  const noticePath='/me/notifications';
  const target=page.locator('#review-'+review);
  // A separate direct visit verifies the pre-existing hashless URL, without
  // combining WPE's known native reload/history crash in one tab.
  const legacy=await page.context().newPage();
  try {
    await legacy.goto(profile);
    await expect(legacy.locator('#tutor-name')).toBeVisible();
    await expect(legacy).toHaveURL(url=>!url.hash);
    expect(await legacy.evaluate(()=>window.scrollY)).toBe(0);
  } finally { await legacy.close(); }
  await page.goto(noticePath);
  await page.route(api+'/tutors/ekaterina-morozova/reviews',route=>route.fulfill({status:503,json:{message:'Временная ошибка'}}),{times:1});
  await page.getByRole('link',{name:/Отзыв опубликован/}).click();
  const retry=page.locator('#profile-reviews').getByRole('button',{name:'Повторить'});
  await expect(retry).toBeInViewport();
  await expect(page).toHaveURL(url=>url.hash==='#review-'+review);
  await retry.click();
  await expect(target).toContainText(text);
  await expect(page).toHaveURL(url=>url.pathname===profile&&url.hash==='#review-'+review);
  await expect(target).toBeInViewport({ratio:0.6});
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/publication-'+info.project.name+'.png'});
  await expectNoHorizontalScroll(page);
  const uncovered=async(id:string)=>page.evaluate(id=>{
    const item=document.getElementById(id)?.getBoundingClientRect();
    const dock=document.querySelector('.trk-tabbar')?.getBoundingClientRect();
    const header=document.querySelector('.hdr')?.getBoundingClientRect();
    return Boolean(item&&item.top>=Math.max(0,header?.bottom??0)-1&&item.bottom<=Math.min(window.innerHeight,dock?.top??window.innerHeight)+1);
  },id);
  await expect.poll(()=>uncovered('review-'+review)).toBe(true);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.getByRole('button',{name:'К уведомлениям',exact:true}).click();
  await expect(page).toHaveURL(url=>url.pathname===noticePath);

  manage("from accounts.models import User; from reviews.services import reply; reply(User.objects.get(pk='u-tutor'),os.environ['FIXTURE_REVIEW'],'"+reply+"')",review);
  const materialTitle='Учебный материал '+review;
  manage("from learning.models import TutorMaterial; from tutors.models import Tutor; TutorMaterial.objects.create(tutor=Tutor.objects.get(pk='ekaterina-morozova'),title='Учебный материал '+os.environ['FIXTURE_REVIEW'],body='Проверочный материал')",review);
  let deliverMaterial!: () => void;
  try {
    const delayedMaterial=new Promise<void>(resolve => { deliverMaterial=resolve; });
    await page.route(api+'/tutors/ekaterina-morozova/materials',async route=>{
      await delayedMaterial;
      await route.continue();
    },{times:1});
    await page.reload();
    await page.getByRole('link',{name:/Репетитор ответил на отзыв/}).click();
    const response=page.locator('#review-reply-'+review);
    await expect(response).toContainText(reply);
    await expect(page).toHaveURL(url=>url.pathname===profile&&url.hash==='#review-reply-'+review);
    try {
      await expect(response).toBeInViewport({ratio:0.6});
      await expect(page.getByText(materialTitle,{exact:true})).toHaveCount(0);
    } finally { deliverMaterial(); }
    // Inserting the real, deliberately delayed material above the review must
    // not move the reply behind the fixed navigation after initial alignment.
    await expect(page.getByText(materialTitle,{exact:true})).toBeVisible();
    await expect.poll(()=>uncovered('review-reply-'+review)).toBe(true);
    if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/reply-'+info.project.name+'.png'});
    const alignedScroll=await page.evaluate(()=>window.scrollY);
    if(browserName==='webkit') await page.keyboard.press('PageUp');
    else await page.mouse.wheel(0,-420);
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeLessThan(alignedScroll-100);
    await page.reload();
    await expect(response).toBeInViewport({ratio:0.6});
    await page.goBack();
    await expect(page).toHaveURL(url=>url.pathname===noticePath);
    const privateReads: string[]=[];
    page.on('request',r=>{if(r.method()==='GET'&&new URL(r.url()).pathname==='/reviews/'+review)privateReads.push(r.url());});
    // A formerly published review may no longer be present. Never fetch private
    // review details or print hidden content; open the ordinary public section.
    manage("from reviews.models import Review; from reviews.services import recalc_rating; r=Review.objects.get(pk=os.environ['FIXTURE_REVIEW']); r.status='rejected'; r.save(update_fields=['status']); recalc_rating(r.tutor)",review);
    await page.getByRole('link',{name:/Репетитор ответил на отзыв/}).click();
    await expect(page).toHaveURL(url=>url.pathname===profile&&url.hash==='#profile-reviews');
    await expect(page.locator('#profile-reviews')).toBeInViewport({ratio:0.1});
    await expect(page.locator('#review-'+review)).toHaveCount(0);
    await expect(page.locator('#review-reply-'+review)).toHaveCount(0);
    expect(privateReads).toEqual([]);
    await page.goBack();
    await expect(page).toHaveURL(url=>url.pathname===noticePath);
  } finally {
    deliverMaterial?.();
    manage("from learning.models import TutorMaterial; TutorMaterial.objects.filter(title='Учебный материал '+os.environ['FIXTURE_REVIEW']).delete()",review);
  }
});

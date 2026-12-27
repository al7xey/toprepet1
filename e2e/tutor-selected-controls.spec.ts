import {test,expect,type Page} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

const before=process.env.TUTOR_C_BASELINE==='1',proof=process.env.TUTOR_C_PROOF;
const shot=async(page:Page,name:string)=>{if(proof) await page.screenshot({path:proof+'/'+(before?'before':'after')+'-'+(process.env.TUTOR_C_ENGINE??'chromium')+'-'+page.viewportSize()?.width+'-'+name+'.png',animations:'disabled'});};
if(process.env.TUTOR_C_ENGINE==='webkit')test.use({browserName:'webkit'});
test.beforeEach(async({page})=>{
  test.skip(!!process.env.E2E_API_URL,'Локальные синтетические данные');
  await login(page,'tutor');
});
async function seed(page:Page,kind:'students'|'materials'|'requests'|'reviews'|'expire'){
 await page.evaluate(kind=>{
  const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)??'{}'),u=s.users.find((item:{id:string})=>item.id===s.sessionUserId),tutor=s.tutors.find((item:{id:string})=>item.id===u.tutorId);
  if(!u||!tutor)throw new Error('Требуется синтетический репетитор');
  const now=new Date().toISOString(),future=new Date(Date.now()+4*86400000).toISOString();
  if(kind==='students'){
    const original=s.lessons.find((l:{tutorId:string})=>l.tutorId===tutor.id);
    s.lessons=Array.from({length:6},(_,i)=>({...original,id:'fixture-lesson-'+i,studentId:'fixture-student-'+i,studentName:i===0?'Алина Учебная':'Ученик '+i,subject:i===0?'Английский':'Математика',start:future,status:'confirmed'}));
  }
  if(kind==='materials'){
   s.learning??={records:[],shares:[],ready:{},materials:{}};
   s.learning.materials[tutor.id]=Array.from({length:7},(_,i)=>({id:'mat-'+i,title:i===0?'Устные упражнения':i===1?'Устные задания':'Урок '+i,subject:i<2?'Английский':'Математика',body:'Короткая учебная памятка',createdAt:now}));
  }
  if(kind==='reviews')s.reviews=[
   {id:'review-a',lessonId:null,tutorId:tutor.id,authorName:'Учебный А',authorNote:'Урок',rating:5,text:'Отзыв с ответом',status:'published',reply:'Спасибо!',createdAt:now},
   {id:'review-b',lessonId:null,tutorId:tutor.id,authorName:'Учебный Б',authorNote:'Урок',rating:5,text:'Отзыв без ответа',status:'published',reply:null,createdAt:now},
  ];
  if(kind==='requests'||kind==='expire'){
    s.profiles[tutor.id].durations=[45,60,90];
    s.requests=Array.from({length:6},(_,i)=>({id:'req-'+i,studentId:'student-'+i,studentName:'Ученик '+i,subject:tutor.subjects[0],subjects:[tutor.subjects[0]],goal:i===0?'Разговорная практика':'Обычный урок',level:'Начальный',budgetMax:4000,schedule:[],description:'Тестовая задача',status:'open',createdAt:now,expiresAt:kind==='expire'?new Date(Date.now()+120000).toISOString():future,responsesCount:0}));
    s.responses=[];
  }
  localStorage.setItem(key,JSON.stringify(s));
 },kind);
}

async function ring(control: import('@playwright/test').Locator) {
 await expect(control).toBeVisible();
 return control.evaluate(el=>({shadow:getComputedStyle(el).boxShadow, background:getComputedStyle(el).backgroundImage, border:getComputedStyle(el).borderWidth}));
}
test('Выбранные фильтры и длительность выделяются только нейтральной кромкой',async({page})=>{
 await seed(page,'reviews');await page.goto('/tutor/reviews');const review=page.getByRole('button',{name:'Без ответа',exact:true});
 const oldReview=await ring(review);await review.click();await review.blur();await expect(review).toHaveAttribute('aria-pressed','true');await shot(page,'selected-review');
 if(!before){await expect.poll(async()=> (await ring(review)).shadow).toMatch(/0px 0px 0px 2px inset$/);expect((await ring(review)).shadow).not.toEqual(oldReview.shadow);}
 await page.goto('/tutor/schedule');const schedule=page.getByRole('button',{name:'Только с уроками'});
 await expect(schedule).toHaveAttribute('aria-pressed','false');const oldSchedule=await ring(schedule);await schedule.click();await schedule.blur();await shot(page,'selected-schedule');
 if(!before){await expect.poll(async()=> (await ring(schedule)).shadow).toMatch(/0px 0px 0px 2px inset$/);expect((await ring(schedule)).shadow).not.toEqual(oldSchedule.shadow);}
 await seed(page,'requests');await page.goto('/tutor/requests');const feed=page.getByRole('button',{name:'Без отклика',exact:true});
 const oldFeed=await ring(feed);await feed.click();await feed.blur();await shot(page,'selected-feed');
 if(!before){await expect.poll(async()=> (await ring(feed)).shadow).toMatch(/0px 0px 0px 2px inset$/);expect((await ring(feed)).shadow).not.toEqual(oldFeed.shadow);}
 await page.getByRole('button',{name:'Откликнуться',exact:true}).first().click();const duration=page.getByRole('button',{name:'90 мин',exact:true});await duration.click();await duration.blur();await shot(page,'selected-duration');
 if(!before){await expect.poll(async()=> (await ring(duration)).shadow).toMatch(/0px 0px 0px 2px inset$/);const now=await ring(duration);expect(now.background).not.toContain('rgb(48, 49, 57)');expect(await page.getByRole('button',{name:'45 мин',exact:true}).getAttribute('aria-pressed')).toBe('false');}
 await expectNoHorizontalScroll(page);
});

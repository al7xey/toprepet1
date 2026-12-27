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
test('Ученик: поиск не сбрасывается после перехода к истории и назад',async({page})=>{
 await seed(page,'students');await page.goto('/tutor/students');
 const search=page.getByRole('searchbox',{name:'Поиск учеников'});
 await search.fill('алина');await expect(page.getByRole('article')).toHaveCount(1);
 await page.getByRole('link',{name:'Истории учеников',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Истории учеников'})).toBeVisible();
 await page.goBack();await expect(search).toHaveValue(before?'':'алина');await shot(page,'student-return');
 if(!before){await expect(page.getByRole('article')).toHaveCount(1);await expect(page.getByText('Алина Учебная')).toBeVisible();const box=await page.getByRole('link',{name:'Истории учеников',exact:true}).boundingBox();expect(box!.height).toBeLessThan(56);}
 await expectNoHorizontalScroll(page);
});
test('Материалы: поиск переживает возврат и удаление выбранной карточки',async({page})=>{
 await seed(page,'materials');await page.goto('/tutor/materials');const search=page.getByRole('searchbox',{name:'Поиск материалов'});
 await search.fill('устные');await expect(page.locator('.wr-material-entry')).toHaveCount(2);
 await page.goto('/tutor/account');await page.goBack();await expect(search).toHaveValue(before?'':'устные');await shot(page,'materials-return');
 if(before)return;
 await page.getByRole('button',{name:'Удалить материал «Устные упражнения»'}).click();await page.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click();
 await expect(search).toHaveValue('устные');await expect(page.locator('.wr-material-entry')).toHaveCount(1);
 await expect(page.getByText('Устные задания',{exact:true})).toBeVisible();await shot(page,'materials-delete-filter');
});
test('Отзывы: фильтр сохраняется в собственном кабинете после возврата',async({page})=>{
 await seed(page,'reviews');await page.goto('/tutor/reviews');const toggle=page.getByRole('button',{name:'Без ответа',exact:true});
 await toggle.click();await expect(page.getByText('Отзыв с ответом')).toHaveCount(0);await page.goto('/tutor/account');await page.goBack();await expect(toggle).toHaveAttribute('aria-pressed',before?'false':'true');await shot(page,'review-return');
 if(!before)await expect(page.getByText('Отзыв с ответом')).toHaveCount(0);
});
test('Заявки: поиск сохраняется после условий и смена длительности не стирает свою цену',async({page})=>{
 await seed(page,'requests');await page.goto('/tutor/requests');const search=page.getByRole('searchbox',{name:'Поиск заявок'});
 await search.fill('разговорная практика');await expect(page.locator('[data-request-row]')).toHaveCount(1);await page.goto('/tutor/account');await page.goBack();await expect(search).toHaveValue(before?'':'разговорная практика');await shot(page,'request-return');
 if(before)await search.fill('разговорная практика');
 await page.getByRole('button',{name:'Откликнуться',exact:true}).click();
 const amount=page.getByLabel('Ваша цена за урок, ₽');await expect(amount).toBeVisible();await amount.fill('2400');
 await page.getByRole('button',{name:'90 мин',exact:true}).click();
 if(!before){await expect(amount).toHaveValue('3600');const choices=await page.locator('.p-response-durations .btn').evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().top)));expect(new Set(choices).size).toBe(1);}
 await shot(page,'offer-duration');await expectNoHorizontalScroll(page);
});
test('Расписание: выбранный фильтр остается при смене вкладки и возвращении из урока',async({page})=>{
 await page.goto('/tutor/schedule');const toggle=page.getByRole('button',{name:'Только с уроками'});
 await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','true');
 await page.getByRole('tab',{name:'Неделя',exact:true}).click();await page.getByRole('tab',{name:'Записи',exact:true}).click();await expect(toggle).toHaveAttribute('aria-pressed',before?'false':'true');await shot(page,'schedule-tabs-return');
 if(before)return;
 await page.locator('.trk-tt-item').first().click();await page.getByRole('link',{name:'К расписанию'}).click();await expect(toggle).toHaveAttribute('aria-pressed','true');
 await expect(page).toHaveURL(/booked=1$/);
});
test('Отклик: дедлайн может истечь, не закрывая уже заполненное окно',async({page})=>{
 await page.clock.install({time:new Date()});await seed(page,'expire');await page.goto('/tutor/requests');await page.getByRole('button',{name:'Откликнуться',exact:true}).first().click();
 await page.getByLabel('Сообщение ученику').fill('Учебное предложение');
 await page.clock.fastForward(180000);
 if(!before){await expect(page.getByText('Срок отклика истек. Сообщение не отправится.')).toBeVisible();await expect(page.getByText('Срок отклика истек. Сообщение не отправится.')).toBeInViewport();await expect(page.getByRole('button',{name:'Отправить',exact:true})).toBeDisabled();}
 await expect(page.getByLabel('Сообщение ученику')).toHaveValue('Учебное предложение');await shot(page,'expired-offer');
});


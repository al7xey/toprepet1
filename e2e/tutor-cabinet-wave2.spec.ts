import {test,expect,type Page} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

const before=process.env.TUTOR_B_BASELINE==='1',proof=process.env.TUTOR_B_PROOF;
const shot=async(page:Page,name:string)=>{if(proof)await page.screenshot({path:proof+'/'+(before?'fixture-before':'fixture-after')+'-'+page.viewportSize()?.width+'-'+name+'.png',animations:'disabled'});};
test.beforeEach(async({page})=>{
  test.skip(!!process.env.E2E_API_URL,'Только синтетическая демоверсия');
  await login(page,'tutor');
});
async function seed(page:Page,kind:'reviews'|'materials'|'requests'|'documents'){
  await page.evaluate(kind=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)??'{}'),u=s.users.find((item:{id:string})=>item.id===s.sessionUserId),tutor=s.tutors.find((item:{id:string})=>item.id===u.tutorId);
    if(!u||!tutor)throw new Error('Требуется синтетический репетитор');
    const future=new Date(Date.now()+4*86400000).toISOString(),now=new Date().toISOString();
    if(kind==='reviews')s.reviews=[
      {id:'test-review-a',lessonId:null,tutorId:tutor.id,authorName:'Синтетический А',authorNote:'Урок',rating:5,text:'Понятное объяснение',status:'published',reply:'Спасибо за отзыв!',createdAt:now},
      {id:'test-review-b',lessonId:null,tutorId:tutor.id,authorName:'Синтетический Б',authorNote:'Урок',rating:5,text:'Помогли понять грамматику',status:'published',reply:null,createdAt:now},
      {id:'test-review-c',lessonId:null,tutorId:tutor.id,authorName:'Синтетический В',authorNote:'Урок',rating:5,text:'Не опубликовано',status:'pending',reply:null,createdAt:now},
    ];
    if(kind==='materials'){
      s.learning??={records:[],shares:[],ready:{},materials:{}};
      s.learning.materials[tutor.id]=Array.from({length:6},(_,i)=>({id:'mat-'+i,title:i===0?'Устные упражнения':'Урок '+i,subject:i===0?'Английский':'Математика',body:'Короткая учебная памятка',createdAt:now}));
    }
    if(kind==='requests'){
      s.requests=Array.from({length:6},(_,i)=>({id:'request-test-'+i,studentId:'test-student-'+i,studentName:'Ученик '+i,subject:tutor.subjects[0],subjects:[tutor.subjects[0]],goal:i===0?'Разговорная практика':'Обычный урок',level:'Начальный',budgetMax:2000,schedule:[],description:'Тестовая задача',status:'open',createdAt:now,expiresAt:future,responsesCount:0}));
      s.responses=[{id:'response-test-0',requestId:'request-test-0',tutorId:tutor.id,request:s.requests[0],price:1000,message:'Учебный отклик',durationMin:60,slots:[],status:'sent',createdAt:now}];
    }
    if(kind==='documents')s.documents[tutor.id]=Array.from({length:20},(_,i)=>({id:'file-'+i,title:'Учебный документ '+i,status:i===0?'checking':'approved',revision:1,downloadUrl:null}));
    localStorage.setItem(key,JSON.stringify(s));
  },kind);
}
test('Длинная лента заявок: поиск, без отклика и срок без потери карточки',async({page})=>{
  await seed(page,'requests');await page.goto('/tutor/requests');
  await expect(page.locator('[data-request-row]')).toHaveCount(6);
  await shot(page,'requests-all');
  if(before)return;
  const search=page.getByRole('searchbox',{name:'Поиск заявок'});
  await search.fill('разговорная практика');await expect(page.locator('[data-request-row]')).toHaveCount(1);
  await expect(page.locator('[data-request-row]')).toContainText('Отклики до');
  await page.getByRole('button',{name:'Без отклика',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Заявки не найдены'})).toBeVisible();
  await shot(page,'requests-filter-empty');
  await page.getByRole('button',{name:'Ко всем заявкам'}).click();await expect(page.locator('[data-request-row]')).toHaveCount(6);
  await expectNoHorizontalScroll(page);
});
test('Документы: недоступный файл и исчерпанный лимит объясняются до выбора файла',async({page})=>{
  await seed(page,'documents');await page.goto('/tutor/documents');
  await expect(page.getByText('Учебный документ 0',{exact:true})).toBeVisible();await shot(page,'document-limit');
  if(before)return;
  await expect(page.getByText(/освободить место для нового/)).toBeVisible();
  const limit=page.getByText(/Достигнут лимит в 20 документов/);await expect(limit).toBeVisible();
  await expect(page.getByRole('button',{name:'Добавить документ',exact:true})).toHaveCount(0);
  await expect(page.locator('input[type=file]')).toBeDisabled();await limit.scrollIntoViewIfNeeded();await shot(page,'document-limit-warning');
});
test('Отзывы: увидеть опубликованные без ответа, не раскрывая неопубликованные',async({page})=>{
  await seed(page,'reviews');await page.goto('/tutor/reviews');await expect(page.getByText('Понятное объяснение')).toBeVisible();
  await shot(page,'reviews');if(before)return;
  await page.getByRole('button',{name:'Без ответа',exact:true}).click();
  await expect(page.getByText('Помогли понять грамматику')).toBeVisible();await expect(page.getByText('Понятное объяснение')).toHaveCount(0);await expect(page.getByText('Не опубликовано')).toHaveCount(0);
  await shot(page,'reviews-unanswered');await page.getByRole('button',{name:'Без ответа',exact:true}).click();await expect(page.getByText('Понятное объяснение')).toBeVisible();
});
test('Материалы: поиск по названию и предмету без чтения всех карточек',async({page})=>{
  await seed(page,'materials');await page.goto('/tutor/materials');await expect(page.getByText('Устные упражнения')).toBeVisible();
  await shot(page,'materials');if(before)return;
  const search=page.getByRole('searchbox',{name:'Поиск материалов'});
  await search.fill('английский');await expect(page.locator('.wr-material-entry')).toHaveCount(1);
  await expect(page.getByText('Устные упражнения')).toBeVisible();await shot(page,'materials-search');
  await search.fill('неизвестный');await expect(page.getByText('Материалы не найдены.')).toBeVisible();await page.getByRole('button',{name:'Все материалы'}).click();await expect(page.locator('.wr-material-entry')).toHaveCount(6);
});
test('Рабочий стол ведет к проведенным занятиям, сохраняя фильтр',async({page})=>{
  test.skip((page.viewportSize()?.width??0)<761,'Desktop summary');
  await page.goto('/tutor/account');await expect(page.getByText('Проведено занятий',{exact:true})).toBeVisible();await shot(page,'account-stats');if(before)return;
  await page.getByRole('link',{name:/Проведено занятий:/}).click();await expect(page).toHaveURL(/scope=past&result=completed/);
  const scope=page.getByLabel('Показать занятия');await expect(scope).toHaveValue('completed');
  await shot(page,'completed-lessons');await scope.selectOption('all');await expect(page).toHaveURL(/scope=past$/);
});


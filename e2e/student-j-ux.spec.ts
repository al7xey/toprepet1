import {expect,test,type Page,type TestInfo,type Locator} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const before=process.env.STUDENT_J_BEFORE==='1',proof=process.env.STUDENT_J_PROOF;
async function shot(page:Page,info:TestInfo,id:string,target?:Locator){
  if(target)await target.scrollIntoViewIfNeeded();
  await expectNoHorizontalScroll(page);
  if(proof)await page.screenshot({path:`${proof}/${info.project.name}-${info.project.use.browserName??process.env.E2E_NEW_BROWSER??'chromium'}-${id}.png`,animations:'disabled'});
}
async function seedHistory(page:Page,n=2){
  await page.evaluate(n=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);const l=s.lessons.find((x:{id:string})=>x.id==='l-4');s.learning??={records:[],shares:[],ready:{},materials:{}};s.learning.records=Array.from({length:n},(_,i)=>({id:'j-rec-'+i,lessonId:i===0?'l-4':'j-less-'+i,subject:'Английский язык',lessonStart:new Date(Date.now()-(i+2)*86400000).toISOString(),tutorId:l.tutorId,tutorName:l.tutorName,covered:'Тема занятия '+(i+1),difficulties:'Времена глаголов',nextTask:'Повторить правило',taskStatus:'assigned',studentAnswer:'',tutorFeedback:'',plan:'',planShared:false,updatedAt:l.start,studentId:s.sessionUserId}));localStorage.setItem(key,JSON.stringify(s));},n);
}
async function setEntry(page:Page,path:string,state:unknown){
  await page.goto(path);
  await page.evaluate(state=>history.replaceState({...history.state,usr:state},''),state);
  await page.reload();
}

test.beforeEach(async({page})=>{test.skip(Boolean(process.env.E2E_API_URL),'Isolated browser demo only');await login(page,'student')});

test('J-ST-01 quick request returns to original profile',async({page},info)=>{
  await page.goto('/me/account');await page.getByRole('navigation',{name:'Быстрые действия'}).getByRole('link',{name:'Создать заявку'}).click();
  await expect(page.getByRole('heading',{name:'Создать заявку'})).toBeVisible();
  await page.getByRole('link',{name:before?'Мои заявки':'Назад в профиль',exact:true}).click();await expect(page).toHaveURL(before?'/me/requests':'/me/account');
  await expect(page.getByRole('heading',{name:before?'Мои заявки':'Профиль',exact:true})).toBeVisible();await shot(page,info,'01');
});
test('J-ST-02 saved draft can be cleared deliberately',async({page},info)=>{
  await page.evaluate(()=>sessionStorage.setItem('toprepet-request-draft',JSON.stringify({owner:'u-student',picked:['Математика'],custom:'',level:'5–9 класс',goals:[],customGoal:'',budget:[null,null],schedule:[],description:'Сохранившийся черновик задачи'})));
  await page.goto('/me/requests/new');await expect(page.locator('textarea')).toHaveValue('Сохранившийся черновик задачи');
  await shot(page,info,'02',page.getByText(/Черновик сохран/));
  if(before)return;await page.getByRole('button',{name:'Очистить черновик'}).click();await expect(page.getByRole('dialog',{name:'Очистить черновик заявки?'})).toBeVisible();await page.getByRole('button',{name:'Очистить',exact:true}).click();await expect(page.locator('textarea')).toHaveValue('');
  await page.reload();await expect(page.locator('textarea')).toHaveValue('');
});
test('J-ST-03 multi-subject AI draft asks which single subject',async({page},info)=>{
  await setEntry(page,'/me/requests/new',{assistantDraft:{subjects:['Математика','Физика'],customSubject:'',level:'5–9 класс',goal:'',schedule:[],description:'Нужны занятия по двум предметам',budgetMin:null,budgetMax:null}});
  const math=page.getByRole('button',{name:'Математика',exact:true}),physics=page.getByRole('button',{name:'Физика',exact:true});await expect(math).toBeVisible();await shot(page,info,'03',math);
  if(before)return;await expect(page.getByText(/В черновике несколько предметов/)).toBeVisible();await expect(math).toHaveAttribute('aria-pressed','false');await expect(physics).toHaveAttribute('aria-pressed','false');await physics.click();await expect(physics).toHaveAttribute('aria-pressed','true');await expect(page.getByText(/В черновике несколько предметов/)).toHaveCount(0);
});
test('J-ST-04 removal of strict budget clears hidden consent',async({page},info)=>{
  await page.goto('/me/requests/new');const max=page.getByRole('spinbutton',{name:'До, ₽'});await max.fill('1500');await page.getByRole('button',{name:/Строго до/}).click();await max.fill('');await max.fill('1800');const flexible=page.getByRole('button',{name:'Готов обсудить'});await shot(page,info,'04',flexible);
  if(before)return;await expect(flexible).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('button',{name:/Строго до/})).toHaveAttribute('aria-pressed','false');
});
test('J-ST-05 reselecting archive tab retains chosen filter',async({page},info)=>{
  await page.goto('/me/lessons?scope=past&result=completed');await expect(page.getByLabel('Показать занятия')).toHaveValue('completed');await page.getByRole('tab',{name:'Прошедшие'}).click();await expect(page.locator('.trk-lesson').first()).toBeVisible();await shot(page,info,'05',page.getByRole('tab',{name:'Прошедшие'}));
  if(before)return;await expect(page).toHaveURL(/result=completed/);await expect(page.getByLabel('Показать занятия')).toHaveValue('completed');
  await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);const r=s.requests[0];s.requests.push({...r,id:'j-closed',status:'closed'},{...r,id:'j-booked',status:'booked'});localStorage.setItem(key,JSON.stringify(s));});await page.goto('/me/requests?status=closed&result=booked');await expect(page.getByLabel('Показать заявки')).toHaveValue('booked');await page.getByRole('tab',{name:'Закрытые'}).click();await expect(page).toHaveURL(/result=booked/);await expect(page.getByLabel('Показать заявки')).toHaveValue('booked');
});
test('J-ST-06 owner request has a real response deadline',async({page},info)=>{
  await page.goto('/me/requests/r-1');const card=page.getByRole('region',{name:'Ваша заявка'}).getByRole('article');await expect(card).toBeVisible();await shot(page,info,'06',card);
  if(before)return;await expect(card.getByText(/Отклики до/)).toBeVisible();await expect(card.locator('time')).toHaveAttribute('datetime',/\d{4}-\d{2}-\d{2}T/);
});
test('J-ST-07 closed response is explicitly labeled',async({page},info)=>{
  await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);s.responses[0].status='closed';localStorage.setItem(key,JSON.stringify(s));});await page.goto('/me/requests/r-1');const card=page.locator('.p-response-card').filter({hasText:'Готовлю к ОГЭ'});await expect(card).toBeVisible();await shot(page,info,'07',card);
  if(before)return;await expect(card.getByText('Отклик закрыт')).toBeVisible();await expect(card.getByRole('button',{name:'Принять и написать'})).toHaveCount(0);
});
test('J-ST-08 accepted offer can choose other time',async({page},info)=>{
  await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);s.responses[0].status='accepted';localStorage.setItem(key,JSON.stringify(s));});await page.goto('/me/requests/r-1');const card=page.locator('.p-response-card').filter({hasText:'Готовлю к ОГЭ'});await expect(card.getByText('Отклик принят')).toBeVisible();await shot(page,info,'08',card);
  if(before)return;await expect(card.getByRole('link',{name:'Выбрать другое время'})).toBeVisible();await expect(card.getByRole('link',{name:'Выбрать другое время'})).toHaveAttribute('href',/request=r-1/);
});
test('J-ST-09 request tutor profile retains desktop return context',async({page},info)=>{
  await page.setViewportSize({width:1440,height:900});await page.goto('/me/requests/r-1');await page.locator('.p-response-card').first().getByRole('link',{name:'Анкета'}).click();await expect(page.locator('.trh-pf-main')).toBeVisible();
  await page.getByRole('link',{name:before?'Все преподаватели':'К заявке',exact:true}).click();await expect(page).toHaveURL(before?/\/teachers\/?$/:/\/me\/requests\/r-1$/);
  await expect(page.getByRole('heading',{name:before?'Репетиторы':'Заявка',level:1,exact:true})).toBeVisible();await shot(page,info,'09');
});
test('J-ST-10 booking linked to request returns to that request',async({page},info)=>{
  const tutor=await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);s.responses[0].status='accepted';localStorage.setItem(key,JSON.stringify(s));return s.responses[0].tutorId as string;});
  await page.goto(`/book/${tutor}?kind=regular&request=r-1`);await expect(page.getByRole('heading',{name:'Когда',exact:true})).toBeVisible();
  await page.getByRole('link',{name:before?'К анкете':'К заявке',exact:true}).click();
  if(before){await expect(page).toHaveURL(/\/teachers\//);await expect(page.locator('.trh-pf-main')).toBeVisible();}
  else{await expect(page).toHaveURL('/me/requests/r-1');await expect(page.getByRole('heading',{name:'Заявка',exact:true})).toBeVisible();}
  await shot(page,info,'10');
});
test('J-ST-11 unavailable preselected booking time explained at calendar',async({page},info)=>{
  await page.goto('/book/ekaterina-morozova?kind=regular&start=2000-01-01T10%3A00%3A00.000Z');await expect(page.getByText('Время недоступно',{exact:true})).toBeVisible();await shot(page,info,'11',page.locator('.p-book-calendar'));
  if(before)return;await expect(page.getByText('Выбранное ранее время больше недоступно. Выберите другое свободное время.')).toBeVisible();
});
test('J-ST-13 explicit dirty profile return protects edits',async({page},info)=>{
  await page.goto('/me/account');await page.getByRole('link',{name:/Редактировать профиль/}).click();await page.getByLabel('Имя',{exact:true}).fill('Несохраненное имя');const back=page.getByRole(before?'link':'button',{name:'Назад в профиль',exact:true});await back.click();
  if(before){await expect(page.getByRole('heading',{name:'Профиль'})).toBeVisible();await shot(page,info,'13');return;}
  await expect(page.getByRole('dialog',{name:'Выйти без сохранения?'})).toBeVisible();await shot(page,info,'13');await page.getByRole('dialog').getByRole('button',{name:'Выйти',exact:true}).click();await expect(page).toHaveURL('/me/account');
});
test('J-ST-14 unchanged personal data is not re-sent',async({page},info)=>{
  await page.goto('/me/account/settings?section=data');const save=page.getByRole('button',{name:'Сохранить',exact:true});await expect(save).toBeVisible();await shot(page,info,'14',save);
  if(before)return;await expect(save).toBeDisabled();await page.getByLabel('Имя',{exact:true}).fill('Ольга Новая');await expect(save).toBeEnabled();
});
test('J-ST-15 search treats е and ё as equivalent names',async({page},info)=>{
  await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);s.tutors[0].name='Алексей Семёнов';s.favoriteTutorIds??={};s.favoriteTutorIds[s.sessionUserId]=s.tutors.slice(0,4).map((t:{id:string})=>t.id);localStorage.setItem(key,JSON.stringify(s));});await page.goto('/me/favorites');const search=page.getByRole('searchbox',{name:'Поиск в избранном'});await search.fill('Семенов');await shot(page,info,'15',search);
  if(before)return;await expect(page.getByText('Алексей Семёнов',{exact:true})).toBeVisible();await expect(page.getByText('Найдено: 1 из 4')).toBeVisible();
});
test('J-ST-16 empty roster forgets stale old search before a new tutor',async({page},info)=>{
  const lessons=await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);const ls=s.lessons;s.lessons=[];sessionStorage.setItem('toprepet-my-tutors-search:'+s.sessionUserId,'Прежний несвязанный запрос');localStorage.setItem(key,JSON.stringify(s));return ls;});await page.goto('/me/tutors');await expect(page.getByText('Репетиторов пока нет')).toBeVisible();
  await page.evaluate(ls=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);s.lessons=ls;localStorage.setItem(key,JSON.stringify(s));},lessons);await page.goto('/me/tutors');await expect(page.getByRole('heading',{name:'Мои репетиторы'})).toBeVisible();await expect.poll(async()=>await page.locator('.mr-member-card').count()+await page.getByText('Репетиторы не найдены',{exact:true}).count()).toBeGreaterThan(0);await shot(page,info,'16');
  if(before)return;await expect(page.locator('.mr-member-card').first()).toBeVisible();
});
test('J-ST-17 bulk selected learning records can be cleared',async({page},info)=>{
  await seedHistory(page);await page.goto('/me/history');const boxes=page.getByLabel('Выбрать для передачи');await boxes.first().check();await boxes.nth(1).check();await expect(page.getByText('Выбрано: 2')).toBeVisible();await shot(page,info,'17',page.locator('.lh-bar'));
  if(before)return;await page.getByRole('button',{name:'Снять выбор',exact:true}).click();await expect(page.locator('.lh-bar')).toHaveCount(0);await expect(boxes.first()).not.toBeChecked();await expect(boxes.nth(1)).not.toBeChecked();
});
test('J-ST-18 long history reveals twelve entries at once',async({page},info)=>{
  await seedHistory(page,14);await page.goto('/me/history');await expect(page.locator('.lh-record').first()).toBeVisible();await shot(page,info,'18',before?page.locator('.lh-record').nth(11):page.getByRole('button',{name:'Показать еще 2'}));
  if(before)return;await expect(page.locator('.lh-record')).toHaveCount(12);await page.getByRole('button',{name:'Показать еще 2'}).click();await expect(page.locator('.lh-record')).toHaveCount(14);
});
test('J-ST-19 stale history filter has recovery rather than blank screen',async({page},info)=>{
  await seedHistory(page);await setEntry(page,'/me/history',{historySubject:'Несуществующий предмет'});await expect(page.getByRole('heading',{name:'История обучения'})).toBeVisible();await expect(page.getByRole('heading',{name:'Сводка'})).toBeVisible();await shot(page,info,'19');
  if(before)return;await expect(page.getByText('По этому предмету пока нет записей')).toBeVisible();await page.getByRole('button',{name:'Все предметы',exact:true}).click();await expect(page.locator('.lh-record').first()).toBeVisible();
});
test('J-ST-20 recipient search can recover from empty results',async({page},info)=>{
  await seedHistory(page);await page.goto('/me/history');await page.getByLabel('Выбрать для передачи').first().check();await page.getByRole('button',{name:'Передать другому репетитору'}).click();const modal=page.getByRole('dialog');await modal.getByRole('searchbox',{name:'Найти репетитора'}).fill('Несуществующий преподаватель 111');await modal.getByRole('button',{name:'Найти',exact:true}).click();await expect(modal.getByText(/Никого не найдено/)).toBeVisible();await shot(page,info,'20');
  if(before)return;await modal.getByRole('button',{name:'Все репетиторы'}).click();await expect(modal.getByLabel('Репетитор')).toBeVisible();
});
test('J-ST-21 reopened genuine review draft is identified as unsent',async({page},info)=>{
  await page.goto('/me/lessons/l-4/review');const text=page.getByRole('textbox',{name:'Ваш отзыв'});await text.fill('Черновик: этот отзыв пока не отправлен.');await page.getByRole('link',{name:'Позже'}).click();await page.goBack();await expect(text).toHaveValue('Черновик: этот отзыв пока не отправлен.');
  if(!before)await expect(page.getByText('Черновик отзыва еще не отправлен.')).toBeVisible();
  await shot(page,info,'21',before?page.getByRole('heading',{name:'Отзыв об уроке'}):page.getByText('Черновик отзыва еще не отправлен.'));
});
test('J-ST-22 corrected privacy password clears obsolete error',async({page},info)=>{
  await page.goto('/me/account/settings?section=privacy');const password=page.getByLabel('Текущий пароль',{exact:true});await password.fill('wrong');await page.getByRole('button',{name:'Скачать основные данные'}).click();await expect(page.getByRole('alert')).toBeVisible();await password.fill('demo');await shot(page,info,'22',page.getByRole('button',{name:'Скачать основные данные'}));
  if(before)return;await expect(page.getByRole('alert')).toHaveCount(0);
});

test('J-ST shared dropdown material: real account timezone opens and selects accessibly',async({page},info)=>{
  test.skip(before,'Native OS menu is not captured as a DOM popup; shared material separately compared');
  await page.goto('/me/account/settings?section=data');const zone=page.getByLabel('Часовой пояс',{exact:true});await zone.click();const choices=page.getByRole('listbox',{name:'Варианты выбора'});await expect(choices).toBeVisible();await shot(page,info,'shared-dropdown');
  await choices.getByRole('option',{name:'Екатеринбург (МСК+2)',exact:true}).click();await expect(zone).toHaveValue('Asia/Yekaterinburg');await expect(choices).toHaveCount(0);await expect(page.getByRole('button',{name:'Сохранить',exact:true})).toBeEnabled();await zone.press('ArrowDown');await expect(choices).toBeVisible();await zone.press('Escape');await expect(choices).toHaveCount(0);await expect(zone).toBeFocused();
});

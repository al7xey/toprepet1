import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test.beforeEach(async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Only isolated demo fixtures');
  await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
});
test('простое открытие опубликованной анкеты не отправляет повторное уведомление; незаполненный обзор не дублируется',async({page})=>{
  await login(page,'admin');await page.goto('/admin/profiles');
  const row=page.getByRole('button',{name:/Открыть анкету: Анна Соколова/});
  await row.click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  const state=()=>page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('toprepet-mock-v5')!);return {count:s.notifications.length,reviews:s.profileReview??{}}});
  const before=await state();await expect(dialog.locator('.trk-modal-foot button')).toHaveCount(1);
  await expect(dialog.getByRole('button',{name:'Скрыть',exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Одобрить',exact:true})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(await state()).toEqual(before);
  await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!),t=s.tutors.find((v:{id:string})=>v.id==='anna-sokolova');s.profiles[t.id]={name:t.name,headline:t.headline,about:'',approach:'',subjects:t.subjects,studyTopicKeys:[],levels:[],experience:t.experience,education:[],price:t.price,introMinutes:t.introMinutes,durations:[60],photo:t.photo,status:t.status,slug:t.id,moderationPending:false};localStorage.setItem(key,JSON.stringify(s));});
  await page.reload();await row.click();await expect(dialog.getByText('Описание и образование не заполнены.',{exact:true})).toHaveCount(1);await expect(dialog.locator('details.ap-dialog-content')).toHaveCount(0);await expectNoHorizontalScroll(page);
});
test('legacy published pending анкета сохраняет явное одобрение и уведомление',async({page})=>{
  await login(page,'admin');await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!),t=s.tutors.find((v:{id:string})=>v.id==='anna-sokolova');s.profiles[t.id]={name:t.name,headline:t.headline,about:t.intro,approach:t.approach,subjects:t.subjects,studyTopicKeys:[],levels:[],experience:t.experience,education:t.achievements,price:t.price,introMinutes:t.introMinutes,durations:[60],photo:t.photo,status:t.status,slug:t.id,moderationPending:true};t.moderationPending=true;localStorage.setItem(key,JSON.stringify(s));});
  await page.goto('/admin/profiles');await page.getByRole('button',{name:/Открыть анкету: Анна Соколова/}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByText('Видна, ждёт проверки',{exact:true})).toBeVisible();
  const before=await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).notifications.length);
  await dialog.getByRole('button',{name:'Одобрить',exact:true}).click();await expect(dialog).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).notifications.length)).toBe(before+1);
  await expect(page.getByRole('button',{name:/Открыть анкету: Анна Соколова/})).toContainText('В каталоге');
});
test('поиск справки и документов содержит единственный сброс при совпадениях, клавиатура остается в поле',async({page})=>{
  for(const [route,label,word,duplicate] of [['/help/','Поиск по вопросам','оплата','Все вопросы'],['/legal/','Поиск по документам и разделам','возврат','Сбросить поиск']]){
    await page.goto(route);const search=page.getByRole('searchbox',{name:label});await search.fill(word);
    await expect(page.getByRole('button',{name:duplicate,exact:true})).toHaveCount(0);
    const clear=page.getByRole('button',{name:'Очистить',exact:true});await expect(clear).toHaveCount(1);
    await clear.press('Enter');await expect(search).toHaveValue('');await expect(search).toBeFocused();
    await search.fill('zzzzzz');await expect(page.getByText(route.includes('help')?'Ответ не найден':'Раздел не найден',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:route.includes('help')?'Все вопросы':'Все документы',exact:true}).click();await expect(search).toHaveValue('');await expectNoHorizontalScroll(page);
  }
});
test('пустая выдача админки предлагает одно восстановление, журнал отмен больше не обрывается пустым экраном',async({page})=>{
  await login(page,'admin');await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!),a=s.tutors[0],b=s.tutors[1],now='2026-12-01T10:00:00Z';s.documents={[a.id]:[{id:'testdoc',title:'Документ 001',status:'checking',revision:1,downloadUrl:null}]};s.reviews=[{id:'review-h',tutorId:a.id,authorName:'Учебный ученик',rating:5,text:'Синтетический отзыв',status:'pending',createdAt:now,reply:null,revision:1}];s.lessons=[{id:'cancel-h',tutorId:a.id,tutorName:'Репетитор А',studentName:'Ученик Первый',subject:'Математика',start:now,status:'cancelled',cancelledAt:'2026-12-01T09:00:00Z',price:1200},{id:'cancel-h2',tutorId:b.id,tutorName:'Репетитор Б',studentName:'Ученик Второй',subject:'Русский язык',start:now,status:'cancelled',cancelledAt:'2026-12-01T05:00:00Z',price:1500},{id:'dispute-h',tutorId:a.id,tutorName:'Репетитор А',studentName:'Ученик Первый',subject:'Математика',start:now,status:'disputed',price:1200}];s.disputes=[{id:'d-h',lessonId:'dispute-h',reason:'Новый спор',text:'Синтетический спор',status:'open',createdAt:now,tutorReply:null,resolution:null}];localStorage.setItem(key,JSON.stringify(s));});
  for(const [route,label,empty,recover] of [['/admin/documents','Поиск на странице документов','Документы не найдены на этой странице','Все документы на странице'],['/admin/reviews','Поиск отзывов','Отзывы не найдены','Все отзывы'],['/admin/disputes','Поиск споров','Споры не найдены','Все споры'],['/admin/cancellations','Поиск по участникам','Отмены не найдены','Сбросить фильтры']]){
    await page.goto(route);const search=page.getByRole('searchbox',{name:label});await search.fill('zzzz');await expect(page.getByText(empty,{exact:true})).toBeVisible();await expect(page.locator('.admin-queue-summary button')).toHaveCount(0);const reset=page.getByRole('button',{name:recover,exact:true});await expect(reset).toHaveCount(1);await reset.click();await expect(search).toHaveValue('');await expect(page.getByText(empty,{exact:true})).toHaveCount(0);await expectNoHorizontalScroll(page);
  }
});

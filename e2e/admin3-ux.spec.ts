import {expect, test, type Page} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
async function seed(page:Page){
  await login(page,'admin');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)??'{}');
    const a=s.tutors[0],b=s.tutors[1],now='2026-12-01T10:00:00Z';
    s.reviews=[['Пётр Тестов',a.id,2],['Мария Стендовая',b.id,5],['Иван Синтетический',a.id,4]].map(([authorName,tutorId,rating],i)=>({id:'admin3-review-'+i,lessonId:null,tutorId,authorName,authorNote:'',rating,text:'Учебный отзыв '+i+' для проверки списка модерации.',status:'pending',createdAt:now,reply:null,revision:1}));
    s.lessons=[{id:'admin3-lesson-0',tutorId:a.id,tutorName:'Репетитор А',studentName:'Ученик Первый',subject:'Математика',start:now,status:'disputed',price:1200},{id:'admin3-lesson-1',tutorId:b.id,tutorName:'Репетитор Б',studentName:'Ученица Второй',subject:'Русский язык',start:now,status:'disputed',price:1500}];
    s.disputes=[{id:'admin3-dispute-0',lessonId:s.lessons[0].id,reason:'Новый спор',text:'Первый синтетический спор, ответа пока нет.',status:'open',createdAt:now,tutorReply:null,resolution:null},{id:'admin3-dispute-1',lessonId:s.lessons[1].id,reason:'Ответ получен',text:'Второй синтетический спор, есть ответ.',status:'tutor_replied',createdAt:'2026-12-02T10:00:00Z',tutorReply:'Учебный ответ.',resolution:null}];
    s.documents={[a.id]:Array.from({length:101},(_,i)=>({id:'admin3-doc-'+String(i+1).padStart(3,'0'), title:'Документ '+String(i+1).padStart(3,'0'),status:'checking',revision:1, downloadUrl:i===0?'https://example.invalid/fixture.pdf':null}))};
    s.chatReports=Array.from({length:201},(_,i)=>({id:'admin3-report-'+String(i+1).padStart(3,'0'),reason:'Синтетическое обращение '+String(i+1).padStart(3,'0'),blocked:false,studentName:'Ученик стенда',tutorName:'Репетитор стенда',fromRole:'student',createdAt:now,resolvedAt:null,assigneeName:null,assigneeId:null,reporterId:null,outcome:null}));
    localStorage.setItem(key,JSON.stringify(s));
  });
}
test.beforeEach(async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Only isolated demo fixtures, no real data');
  await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
});
test('Очередь отзывов: поиск по словам, оценки и сохранение черновика при отборе',async({page})=>{
  await seed(page);await page.goto('/admin/reviews');
  await page.getByRole('button',{name:'Нужна доработка'}).first().click();
  const draft=page.getByLabel('Что нужно исправить');await draft.fill('Уточнить учебное описание');
  const search=page.getByRole('searchbox',{name:'Поиск отзывов'});await search.fill('иван');
  await expect(page.getByRole('article')).toHaveCount(1);await expect(draft).not.toBeVisible();
  await search.fill('тестов петр');await expect(page.getByRole('article')).toHaveCount(1);await expect(draft).toHaveValue('Уточнить учебное описание');
  await expect(page.getByText('Найдено: 1 из 3')).toBeVisible();
  await search.fill('');await page.getByLabel('Оценка отзыва').selectOption('high');await expect(page.getByRole('article')).toHaveCount(2);
  await page.getByRole('button',{name:'Сбросить фильтры'}).click();await expect(page.getByRole('article')).toHaveCount(3);await expectNoHorizontalScroll(page);
});
test('Споры с ответом видны первыми; поиск по участнику и предмету не теряет остальные дела',async({page})=>{
  await seed(page);await page.goto('/admin/disputes');
  await expect(page.locator('.trk-list .trk-card').first()).toContainText('Ответ получен');
  const search=page.getByRole('searchbox',{name:'Поиск споров'});await search.fill('второй русский');
  await expect(page.locator('.trk-list .trk-card')).toHaveCount(1);await expect(page.locator('.trk-list .trk-card')).toContainText('Ответ получен');
  await search.fill('несуществующий');await expect(page.getByText('Споры не найдены')).toBeVisible();
  await page.getByRole('button',{name:'Все споры'}).click();await expect(page.locator('.trk-list .trk-card')).toHaveCount(2);await expectNoHorizontalScroll(page);
});
test('Документы: поиск только на странице, пояснение обязательной причины и продолжение в пустой выдаче',async({page})=>{
  await seed(page);await page.goto('/admin/documents');
  const search=page.getByRole('searchbox',{name:'Поиск на странице документов'});
  await search.fill('документ 001');await expect(page.locator('.admin-document-card:visible')).toHaveCount(1);
  await page.getByRole('button',{name:'Отклонить документ',exact:true}).click();await page.getByLabel('Причина отклонения').selectOption('other');
  await expect(page.getByText('Обязательное пояснение, до 500 символов.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Отклонить и сообщить'})).toBeDisabled();
  await search.fill('нет совпадений');await expect(page.getByText('Документы не найдены на этой странице')).toBeVisible();
  await page.getByRole('button',{name:'Следующие документы'}).click();await expect(search).toHaveValue('нет совпадений');
  await page.getByRole('button',{name:'Все документы на странице'}).click();await expect(page.getByText('Документ 101',{exact:true})).toBeVisible();await expectNoHorizontalScroll(page);
});
test('Жалобы: предыдущая страница сохраняется после поиска номера и видна позиция',async({page})=>{
  await seed(page);await page.goto('/admin/chat-reports');
  await page.getByRole('button',{name:'Следующие жалобы'}).click();await expect(page.getByText('Синтетическое обращение 101')).toBeVisible();
  await page.getByRole('button',{name:'Следующие жалобы'}).click();await expect(page.getByText('Синтетическое обращение 201')).toBeVisible();
  await expect(page.getByText('Страница 3 · Жалоб на странице: 1')).toBeVisible();
  await page.getByLabel('Номер обращения').fill('admin3-report-201');await page.getByRole('button',{name:'Найти',exact:true}).click();
  await page.getByRole('button',{name:'Вернуться к результатам'}).click();
  await page.getByRole('button',{name:'Предыдущая страница'}).click();await expect(page.getByText('Синтетическое обращение 101')).toBeVisible();await expectNoHorizontalScroll(page);
});
test('Поиск анкеты находит имя в другом порядке; метрики обновляются без перезагрузки',async({page})=>{
  await login(page,'admin');await page.goto('/admin/profiles');
  await page.getByRole('searchbox',{name:'Поиск анкеты'}).fill('Соколова Анна');await expect(page.locator('.trk-admin-row')).toHaveCount(1);
  await page.goto('/admin/metrics');const timestamp=page.locator('output.admin-queue-summary time');await expect(timestamp).toBeVisible();
  const old=await timestamp.getAttribute('datetime');await page.getByRole('button',{name:'Обновить метрики'}).click();await expect.poll(()=>timestamp.getAttribute('datetime')).not.toBe(old);await expectNoHorizontalScroll(page);
});
test('Помощь сохраняет тему при смене роли; единственный ответ открывается',async({page})=>{
  await page.goto('/help/');const search=page.getByRole('searchbox',{name:'Поиск по вопросам'});await search.fill('оплата');
  await page.getByRole('tab',{name:'Репетитору'}).click();await expect(search).toHaveValue('оплата');await expect(page.getByText(/Найдено ответов:/)).toBeVisible();
  await search.fill('самозанятого');await expect(page.locator('.p-help-faq details')).toHaveCount(1);await expect(page.locator('.p-help-faq details')).toHaveAttribute('open','');
  await expect(page.getByRole('button',{name:'Все вопросы'})).toHaveCount(0);await page.getByRole('button',{name:'Очистить',exact:true}).press('Enter');await expect(search).toHaveValue('');await expect(search).toBeFocused();await expectNoHorizontalScroll(page);
});
test('Правовые разделы находятся в другом порядке слов; возврат к содержанию убирает устаревший якорь',async({page})=>{
  await page.goto('/legal/');const search=page.getByRole('searchbox',{name:'Поиск по документам и разделам'});await search.fill('денег возврат');
  await expect(page.getByText(/Документов:.*Разделов:/)).toBeVisible();await page.getByRole('link',{name:'Возврат денег',exact:true}).click();
  await expect(page).toHaveURL(/#refund$/);await page.getByRole('button',{name:'К содержанию'}).click();await expect(page).toHaveURL(/\/legal\/payment-refund\/$/);await expect(page.getByRole('navigation',{name:'Содержание документа'})).toBeInViewport();
  await page.getByRole('link',{name:'Все документы'}).click();await expect(search).toHaveValue('денег возврат');await expectNoHorizontalScroll(page);
});

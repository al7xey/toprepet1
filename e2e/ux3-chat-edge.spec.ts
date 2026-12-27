import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Только синтетические данные демо');

test('гостевой чат: редактирование неотвеченного вопроса сохраняет следующий черновик отдельно и история ищется по словам',async({page})=>{
 await page.goto('/assistant');await page.evaluate(()=>{
  const now=Date.now();const mk=(id:string,title:string,question:string,answer:unknown)=>({id,title,updatedAt:now,turns:[{id:'turn-'+id,question,answer}]});
  localStorage.setItem('toprepet-guest-assistant-v1',JSON.stringify({activeId:'error',threads:[mk('error','Задание по процентам','Вопрос не получил ответ',null),mk('math','Математика: линейные уравнения','Пример задачи',{text:'Синтетический ответ',source:'demo',subjectCatalogUrl:null}),mk('eng','Английские неправильные глаголы','Правило',{text:'Синтетический ответ',source:'demo',subjectCatalogUrl:null})]}));
 });
 await page.reload();const input=page.getByRole('textbox',{name:'Сообщение помощнику'});
 await input.fill('Следующий вопрос');await page.getByRole('button',{name:'Изменить вопрос'}).click();await expect(input).toHaveValue('Вопрос не получил ответ');
 await page.getByRole('button',{name:'Другой черновик'}).click();await expect(input).toHaveValue('Следующий вопрос');
 await page.getByRole('button',{name:'Другой черновик'}).click();await expect(input).toHaveValue('Вопрос не получил ответ');
 await expect(page.locator('.guest-message.user')).toHaveCount(0);
 await page.getByRole('button',{name:'История',exact:true}).click();
 const search=page.getByRole('searchbox',{name:'Поиск в истории'});await search.fill('уравнения   математика');
 await expect(page.locator('.p-guest-history-list li')).toHaveCount(1);await expect(page.locator('.p-guest-history-list')).toContainText('Математика');
 await search.fill('несуществующий');await expect(page.getByText('Чаты не найдены.')).toBeVisible();
 await page.getByRole('button',{name:'Сбросить поиск'}).click();await expect(page.locator('.p-guest-history-list li')).toHaveCount(2);
 await expectNoHorizontalScroll(page);
});

test('выбранное фото и черновик переживают возврат в список, но не отправляются сами',async({page})=>{
 await login(page,'student');await page.goto('/me/chats');
 const row=page.locator('nav.tg-rows a').first();await row.click();
 const field=page.locator('.tg-compose textarea');await field.fill('Неотправленный текст');
 const bytes=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;return canvas.toDataURL('image/png').split(',')[1]});
 await page.locator('.tg-compose input[type=file]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
 await expect(page.getByAltText('Фото перед отправкой')).toBeVisible();
 const messages=await page.locator('.tg-thread .tg-msg').count();
 await page.locator('.tg-back').click();await expect(row).toContainText('Черновик:');
 await row.click();await expect(field).toHaveValue('Неотправленный текст');await expect(page.getByAltText('Фото перед отправкой')).toBeVisible();
 await expect(page.locator('.tg-thread .tg-msg')).toHaveCount(messages);
 await page.locator('.tg-compose input[type=file]').setInputFiles({name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)});
 await expect(page.getByText('Файл пуст. Выберите другое фото.')).toBeVisible();await expect(page.getByAltText('Фото перед отправкой')).toBeVisible();
 await page.getByRole('button',{name:'Убрать фото'}).click();await expect(page.getByAltText('Фото перед отправкой')).toBeHidden();await expect(field).toHaveValue('Неотправленный текст');
 await expectNoHorizontalScroll(page);
});

test('в заблокированной переписке пустое меню чужого фото отсутствует, просмотр фотографии остается',async({page})=>{
 await login(page,'student');await page.goto('/me/chats');
 await page.evaluate(()=>{
  const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);const c=s.conversations.find((x:{id:string})=>x.id==='c-1');c.blocked=true;
  const peer=s.messages.find((m:{conversationId:string;authorId:string})=>m.conversationId===c.id&&m.authorId&&m.authorId!==s.sessionUserId).authorId;
  const png=document.createElement('canvas');png.width=32;png.height=32;
  s.messages.push({id:'synthetic-blocked-photo',conversationId:c.id,authorId:peer,kind:'photo',text:'',imageUrl:png.toDataURL('image/png'),at:new Date().toISOString(),read:true});
  localStorage.setItem(key,JSON.stringify(s));
 });
 await page.goto('/me/chats/c-1');const photo=page.locator('.tg-msg.has-photo').last();
 await expect(photo).toBeVisible();await expect(photo.locator('.tg-msg-more')).toHaveCount(0);
 await photo.getByRole('button',{name:'Увеличить фото'}).click();await expect(page.getByRole('dialog',{name:'Фото в сообщении'})).toBeVisible();
});

test('сложные темы: ограничение видно до отправки, дубликат не создается',async({page})=>{
 await page.goto('/assistant');await page.getByText('Сложные темы',{exact:true}).click();
 const name=page.getByLabel('Название темы'),save=page.getByRole('button',{name:'Сохранить тему'});
 await name.fill('x'.repeat(101));await expect(save).toBeDisabled();await expect(page.getByText('Сократите название до 100 символов.')).toBeVisible();
 await name.fill('Квадратные уравнения');await save.click();await expect(page.getByText('Тема сохранена.')).toBeVisible();
 await name.fill('квадратные уравнения');await save.click();await expect(page.getByText('Эта тема уже сохранена.')).toBeVisible();await expect(page.locator('.as-topic-pick')).toHaveCount(1);
});

test('карта теста показывает все номера без горизонтального скролла; выбор предыдущего сохраняет ответ',async({page})=>{
 await page.goto('/learn/math/percent');await page.getByRole('button',{name:'К вопросам'}).click();
 const map=page.locator('.study-question-map');await page.locator('.study-question-jump summary').click();await expect(map.getByRole('button')).toHaveCount(10);
 expect(await map.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
 await map.getByRole('button',{name:'Вопрос 5',exact:true}).click();await expect(page.getByText('Вопрос 5 из 10')).toBeVisible();
 await page.locator('.p-study-question input[type=radio]').first().check();await expect(map.getByRole('button',{name:'Вопрос 5, есть ответ'})).toHaveAttribute('aria-current','step');
 await map.getByRole('button',{name:'Вопрос 1',exact:true}).click();await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
 await map.getByRole('button',{name:'Вопрос 5, есть ответ'}).click();await expect(page.locator('.p-study-question input[type=radio]').first()).toBeChecked();
 await expectNoHorizontalScroll(page);
});

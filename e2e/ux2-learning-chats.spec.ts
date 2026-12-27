import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Только локальные синтетические данные');
test('гостевой чат: пример рядом с полем, честный путь к фото и отсутствие пустой стрелки',async({page})=>{
  await page.goto('/assistant');const form=page.locator('.guest-compose'),question=form.getByRole('textbox');
  const example=page.getByRole('button',{name:'Как найти процент от числа?'});
  const login=page.getByRole('link',{name:'Войти, чтобы прикрепить фото'});
  await expect(login).toHaveAttribute('href','/login?next=%2Fme%2Fchats%2Fassistant');
  await expect(form.locator('.tg-attach')).toHaveCount(0);await expect(example).toBeVisible();
  expect((await example.boundingBox())!.y).toBeLessThan((await question.boundingBox())!.y);
  await question.fill('  ');await expect(form.locator('.tg-send')).toBeHidden();await question.fill('');
  await example.click();await expect(question).not.toHaveValue('');await expect(form.locator('.tg-send')).toBeVisible();
  await form.locator('.tg-send').click();await expect(page.locator('.guest-message.assistant')).toContainText('Процент');
  await expect(page.getByRole('button',{name:'Объясни иначе'})).toHaveCount(0);
  await page.getByText('Сложные темы',{exact:true}).click();
  await page.getByLabel('Название темы').fill('Длинная сохраненная тема про систему уравнений с несколькими неизвестными');
  await page.getByRole('button',{name:'Сохранить тему'}).click();await expect(page.locator('.as-topic-pick')).toBeVisible();
  await page.locator('.as-topic-pick').click();await expect(question).toHaveValue(/Длинная сохраненная тема/);
  await expectNoHorizontalScroll(page);
});

test('тесты: однотипные контролы, доступный номер вопроса, односложное действие без переноса',async({page})=>{
  await page.goto('/learn');const search=page.locator('.p-study-filters .trk-search'),select=page.locator('.p-study-filters .trh-drop > summary');
  await expect(search).toBeVisible();await expect(select).toBeVisible();
  const searchHeight=await search.evaluate(e=>e.getBoundingClientRect().height),selectHeight=await select.evaluate(e=>e.getBoundingClientRect().height);
  expect(Math.abs(searchHeight-selectHeight)).toBeLessThan(3);
  await page.getByRole('link',{name:'Проценты от числа',exact:true}).click();
  await page.getByRole('button',{name:'К вопросам'}).click();
  const skip=page.getByRole('button',{name:'Пропустить',exact:true});
  await expect(skip).toBeVisible();
  const lines=await skip.evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return Math.round(r.getClientRects().length)});
  expect(lines).toBe(1);
  await page.locator('.study-question-jump summary').click();await page.getByRole('button',{name:'Вопрос 5',exact:true}).click();
  await expect(page.getByText('Вопрос 5 из 10')).toBeVisible();
  await page.getByRole('button',{name:'Вопрос 1',exact:true}).click();await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('учебный компактный чат остается частью кабинета, а ввод не маскирует черновик',async({page})=>{
  await login(page,'student');await page.goto('/me/assistant');
  const mini=page.getByRole('region',{name:'Компактный чат'}),expand=mini.getByRole('link',{name:'Развернуть чат'}),field=mini.getByRole('textbox');
  await expect(expand).toHaveText('Развернуть');
  await field.fill('Найди репетитора по математике');await expect(mini.getByRole('button',{name:'Найти по математике'})).toHaveCount(0);
  await expand.click();await expect(page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'})).toHaveValue('Найди репетитора по математике');
  await expectNoHorizontalScroll(page);
});

test('диалоги: результаты фильтра видны, список свободный, активный фильтр сохраняется',async({page})=>{
  await login(page,'student');await page.goto('/me/chats');
  const inbox=page.locator('.tg-rows'),read=page.getByRole('button',{name:/Непрочитанные/});await read.click();
  await expect(page.locator('.tg-filter-count')).toHaveText('Найдено: 1');await expect(inbox).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await inbox.getByRole('link').first().click();await expect(page.locator('.tg-compose textarea')).toBeVisible();
  await expect(page.locator('.tg-head .tg-row-time')).toHaveCount(0);
  if(await page.locator('.tg-back').isVisible()){await page.locator('.tg-back').click();await expect(read).toHaveAttribute('aria-pressed','true');}
  await expectNoHorizontalScroll(page);
});

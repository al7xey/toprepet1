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
  await expect(mini.getByText('Разбор задач недоступен. Можно найти репетитора.',{exact:true})).toBeVisible();
  await expand.click();await expect(page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'})).toHaveValue('Найди репетитора по математике');
  await expectNoHorizontalScroll(page);
});

test('диалоги: свободный список, точный счетчик без отдельного фильтра; поиск сохраняется',async({page})=>{
  await login(page,'student');await page.goto('/me/chats');
  const inbox=page.locator('.tg-rows'),links=inbox.getByRole('link');
  await expect(links).toHaveCount(2);
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    const rows=s.conversations.filter((c:{studentId:string})=>c.studentId===s.sessionUserId);
    for(let i=0;i<120;i++)s.messages.push({id:'synthetic-unread-'+i,conversationId:rows[1].id,authorId:rows[1].tutorId,kind:'text',text:'Синтетическое',at:rows[1].updatedAt,read:false});
    // Actual mock message-derived counts, never real message submissions.
    const extra=s.tutors.filter((t:{id:string})=>!rows.some((c:{tutorId:string})=>c.tutorId===t.id)).slice(0,3);
    [9,10,0].forEach((count,index)=>{
      const tutor=extra[index],id='badge-fixture-'+count,at=new Date(Date.parse(rows[1].updatedAt)-(index+1)*86400000).toISOString();
      s.conversations.push({...rows[1],id,tutorId:tutor.id,peerName:tutor.name,peerPhoto:tutor.photo,lastMessage:'Тестовый диалог',updatedAt:at,unread:count});
      for(let i=0;i<count;i++)s.messages.push({id:id+'-'+i,conversationId:id,authorId:tutor.id,kind:'text',text:'Синтетическое',at,read:false});
    });
    localStorage.setItem(key,JSON.stringify(s));
    // Legacy persisted navigation state must not hide read conversations.
    history.replaceState({...history.state,usr:{chatList:{owner:s.sessionUserId,query:'',unreadOnly:true}}},'');
  });
  await page.reload();await expect(links).toHaveCount(5);
  await expect(page.getByRole('button',{name:/Непрочитанные/})).toHaveCount(0);
  await expect(page.locator('.tg-filter-count')).toHaveCount(0);
  await expect(inbox.locator('.tg-unread')).toHaveCount(4);
  await expect(inbox.locator('.tg-unread .trk-sr')).toHaveText(['Непрочитанных: 1','Непрочитанных: 120','Непрочитанных: 9','Непрочитанных: 10']);
  await expect(inbox.locator('.tg-unread [aria-hidden=true]')).toHaveText(['1','99+','9','10']);
  await expect(inbox.locator('a[href$="badge-fixture-0"] .tg-unread')).toHaveCount(0);
  for(const badge of await inbox.locator('.tg-unread').all()){
    await expect(badge).toHaveCSS('background-color','rgb(48, 49, 57)');await expect(badge).toHaveCSS('color','rgb(255, 255, 255)');
    await expect(badge).toHaveCSS('border-radius','999px');
    const value=badge.locator('[aria-hidden=true]');
    const box=await badge.boundingBox(); const text=await value.boundingBox();
    const size=await badge.evaluate(el=>{const style=getComputedStyle(el);return [parseFloat(style.width),parseFloat(style.height)]});
    expect(Math.abs(size[1]-18)).toBeLessThan(.05);
    expect(size[0]).toBeGreaterThanOrEqual(17.95);expect(size[0]).toBeLessThan(28);
    if((await value.innerText()).length===1)expect(Math.abs(size[0]-18)).toBeLessThan(.05);
    else expect(size[0]).toBeGreaterThan(18);
    expect(Math.abs((box!.x+box!.width/2)-(text!.x+text!.width/2))).toBeLessThanOrEqual(.5);
    expect(Math.abs((box!.y+box!.height/2)-(text!.y+text!.height/2))).toBeLessThanOrEqual(.5);
    await expect(badge).toHaveCSS('backdrop-filter','none');
    const font=await badge.evaluate(el=>({size:parseFloat(getComputedStyle(el).fontSize),weight:getComputedStyle(el).fontWeight}));
    expect(Math.abs(font.size-10)).toBeLessThan(.05);expect(font.weight).toBe('700');
    // Keep the full label inside its compact oval at desktop document zoom.
    expect(text!.width).toBeLessThan(box!.width-2);expect(text!.height).toBeLessThan(box!.height-2);
  }
  await expect(inbox).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const name=await links.first().locator('.tg-person-name').innerText();
  const query=page.getByRole('searchbox',{name:'Поиск диалогов по имени или последнему сообщению'});
  await query.fill(name.split(' ')[0]);await expect(page.locator('.tg-filter-count')).toHaveText('Найдено: 1');
  await links.first().click();await expect(page.locator('.tg-compose textarea')).toBeVisible();
  await expect(page.locator('.tg-head .tg-row-time')).toHaveCount(0);
  if(await page.locator('.tg-back').isVisible()){await page.locator('.tg-back').click();await expect(query).toHaveValue(name.split(' ')[0]);await expect(links).toHaveCount(1);}
  await expectNoHorizontalScroll(page);
});

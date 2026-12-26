import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

for(const role of ['student','tutor'] as const) {
  test(`Свободный список ${role}: строки без общей панели, поисковый контекст и переходы`,async({page})=>{
    test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
    await login(page,role);
    const path=role==='student'?'/me/chats':'/tutor/chats';
    await page.goto(path);
    const nav=page.getByRole('navigation',{name:'Список переписок'}),rows=nav.getByRole('link');
    await expect(rows.first()).toBeVisible();
    for(const panel of [page.locator('.tg-inbox'),page.getByLabel('Диалоги',{exact:true}),nav]) {
      await expect(panel).toHaveCSS('background-image','none');
      await expect(panel).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(panel).toHaveCSS('box-shadow','none');
      await expect(panel).toHaveCSS('border-top-width','0px');
    }
    const first=rows.first(),peer=await first.locator('.tg-person-name').innerText();
    expect(await first.evaluate(e=>(e as HTMLElement).offsetHeight)).toBeGreaterThanOrEqual(44);
    await expect(first).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(first).toHaveCSS('box-shadow','none');
    const search=page.getByLabel('Поиск диалогов по имени или последнему сообщению');
    await search.fill('нетсовпадений999');await expect(page.getByText('Диалоги не найдены.',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Показать все диалоги'}).click();await expect(search).toHaveValue('');
    await search.fill(peer);await expect(rows).toHaveCount(1);
    await first.click();await expect(page.locator('.tg-head').getByText(peer,{exact:true})).toBeVisible();
    if((page.viewportSize()?.width??1440)>=1160) {
      await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
      await expect(nav.locator('a[aria-current="page"]')).toHaveCSS('box-shadow','none');
    }else{
      await page.getByRole('link',{name:'Назад к списку',exact:true}).click();
      await expect(search).toHaveValue(peer);
      await expect(rows).toHaveCount(1);
    }
    await expectNoHorizontalScroll(page);
  });
}

test('Длинный список человеческих диалогов прокручивается до последней строки без перекрытия нижним меню',async({page})=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',state=JSON.parse(localStorage.getItem(key)!);
    const seed=state.conversations.find((c:{id:string})=>c.id==='c-1');
    const extras=Array.from({length:25},(_,i)=>({...seed,id:'qa-inbox-'+i,peerName:'Репетитор '+String(i+1),lastMessage:'Проверка прокрутки',unread:i%3,updatedAt:new Date(2020,0,i+1).toISOString()}));
    state.conversations.push(...extras);localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/me/chats');
  const nav=page.getByRole('navigation',{name:'Список переписок'}),rows=nav.getByRole('link');
  await expect(rows).toHaveCount(27);
  const last=rows.last();
  await last.scrollIntoViewIfNeeded();
  await last.click({trial:true});
  await expect(last).toBeInViewport({ratio:.5});
  await expectNoHorizontalScroll(page);
});

for(const role of ['student','tutor'] as const) {
  test(`Пустой список ${role}: состояние объяснено, искусственных диалогов нет`,async({page})=>{
    test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
    await login(page,role);
    // Browser-local synthetic fixture only; no account or conversation on a server is changed.
    await page.evaluate(()=>{
      const key='toprepet-mock-v5',state=JSON.parse(localStorage.getItem(key)!);
      state.conversations=[];localStorage.setItem(key,JSON.stringify(state));
    });
    await page.goto(role==='student'?'/me/chats':'/tutor/chats');
    await expect(page.getByText('Сообщений пока нет',{exact:true})).toBeVisible();
    await expect(page.getByRole('navigation',{name:'Список переписок'}).getByRole('link')).toHaveCount(0);
    if(role==='student')await expect(page.getByRole('link',{name:'Найти репетитора',exact:true})).toBeVisible();
    else await expect(page.getByText('Ученик пишет первым:',{exact:false})).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

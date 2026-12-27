import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

// The actual HTTP client is intercepted with isolated synthetic account/list
// responses. No send, external credentials or data writes are needed.
for (const role of ['student','tutor'] as const) {
  test(`${role}: список диалогов владеет первым GET, ошибка и повтор не теряются`, async ({page,baseURL})=>{
    const api=process.env.E2E_API_URL?.replace(/\/$/,'')??'';
    test.skip(!api||!baseURL||!/^http:\/\/127\.0\.0\.1:\d+(?:\/.*)?$/.test(api),'Локальный HTTP-клиент, не внешняя среда');
    const headers={'Access-Control-Allow-Origin':new URL(baseURL!).origin,'Access-Control-Allow-Credentials':'true'};
    const user={id:role==='student'?'qa-student':'qa-tutor',name:'Тестовый пользователь',role,email:'qa@example.invalid',emailVerified:true,onboarded:true,timezone:'Europe/Moscow',tutorId:role==='tutor'?'qa-tutor':undefined};
    const chat={id:'qa-chat',tutorId:'qa-tutor',studentId:'qa-student',peerName:'Тестовый собеседник',peerPhoto:null,lastMessage:'Привет!',updatedAt:new Date().toISOString(),unread:2};
    let gets=0,writes=0,reads=0;
    const message={id:'qa-msg',conversationId:chat.id,authorId:role==='student'?'qa-tutor':'qa-student',kind:'text',text:'Привет!',at:new Date().toISOString()};
    await page.route(api+'/**',async route=>{
      const request=route.request(), endpoint=request.url().slice(api.length);
      if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'content-type'}});
      if(request.method()==='POST'&&endpoint==='/conversations/qa-chat/read'){
        reads++; chat.unread=0;
        expect(request.postDataJSON()).toEqual({throughMessageId:message.id});
        return route.fulfill({status:204,headers});
      }
      if(request.method()!=='GET'){writes++;return route.fulfill({status:204,headers})}
      if(endpoint==='/auth/me')return route.fulfill({headers,json:user});
      if(endpoint==='/conversations/qa-chat')return route.fulfill({headers,json:chat});
      if(endpoint==='/conversations/qa-chat/messages')return route.fulfill({headers,json:[message]});
      if(endpoint==='/me/conversations'){
        gets++;
        if(gets===1)return route.abort('failed');
        return route.fulfill({headers,json:[chat]});
      }
      return route.fulfill({headers,json:[]});
    });
    await page.goto(role==='student'?'/me/chats':'/tutor/chats');
    await expect(page.getByRole('heading',{name:'Сообщения',exact:true})).toBeVisible();
    const retry=page.locator('.tg-list-error').getByRole('button',{name:'Повторить',exact:true});
    await expect(retry).toBeVisible();
    expect(gets).toBe(1);
    await expect(page.getByText('Тестовый собеседник',{exact:true})).toHaveCount(0);
    await retry.click();
    await expect(page.getByText('Тестовый собеседник',{exact:true})).toBeVisible();
    await expect(retry).toHaveCount(0);
    expect(gets).toBe(2);
    await expect(page.locator('.tg-row .trk-unread-count')).toHaveText(/2/);
    const shellChat=page.locator('.trh-page .tabbar a, .trk-sidebar a').filter({has:page.locator('.trk-unread-count')});
    await expect(shellChat.first()).toHaveAttribute('aria-label',/непрочитанных: 2/);
    await page.locator('.tg-row').click();
    await expect(page.getByRole('log')).toContainText('Привет!');
    await expect.poll(()=>reads).toBeGreaterThan(0);
    await page.locator('.tg-back').click();
    await expect(page.locator('.tg-row')).toBeVisible();
    await expect(page.locator('.tg-row .trk-unread-count')).toHaveCount(0);
    await expect(shellChat).toHaveCount(0);
    if(role==='student'){
      for(const path of ['/me/chats/new','/me/chats/assistant']){
        const previous=gets;
        chat.unread=2;
        await page.goto(path);
        await expect.poll(()=>gets).toBeGreaterThan(previous);
      }
    }
    expect(writes).toBe(0);
    await expect(page.locator('main')).toHaveCount(1);
    await expectNoHorizontalScroll(page);
  });
}

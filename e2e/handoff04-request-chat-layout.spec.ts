import {randomBytes} from 'node:crypto';
import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

const api=process.env.E2E_API_URL;
const local=(value?:string)=>!!value && /^http:\/\/127\.0\.0\.1:\d+$/.test(value);
test.beforeEach(({baseURL})=>{test.skip(!local(api)||!local(baseURL),'Только изолированный Django с тестовыми аккаунтами');});

test('Отклик: действия остаются видимыми при прокрутке длинного предложения',async({page,baseURL})=>{
  await login(page,'student');
  // Letters avoid contact-like numbers and isolate repetitions inside a reused test DB.
  const marker=Array.from(randomBytes(7),byte=>String.fromCharCode(97+byte%26)).join('');
  const created=await page.request.post(api+'/requests',{headers:{Origin:baseURL!},data:{subject:'Английский язык',subjects:['Английский язык'],goal:`Практика устной речи: ${marker}`,level:'Студент',description:'Хочу подготовиться к собеседованию.',budgetMax:1800,budgetDurationMin:60,schedule:[]}});
  expect(created.status(),await created.text()).toBe(201);
  const {id}=await created.json();
  await page.context().clearCookies();
  await login(page,'tutor');
  await page.goto('/tutor/requests/'+id);
  const modal=page.getByRole('dialog',{name:'Отклик на заявку'});
  const send=modal.getByRole('button',{name:'Отправить',exact:true});
  await expect(send).toBeVisible();
  await expect(modal.locator('.p-response-duration')).toContainText('60 мин');
  const before=await send.boundingBox();
  const box=await page.evaluate(()=>innerHeight);
  expect(before!.y).toBeGreaterThanOrEqual(0);
  expect(before!.y+before!.height).toBeLessThanOrEqual(box+1);
  await modal.locator('.trk-modal-body').evaluate(e=>{e.scrollTop=e.scrollHeight;});
  expect(Math.abs((await send.boundingBox())!.y-before!.y)).toBeLessThanOrEqual(1);
  await expectNoHorizontalScroll(page);
});

test('Чат: действия рядом, исходящие выделены, отзыв открывается',async({page})=>{
  await login(page,'student');
  const data=await (await page.request.get(api+'/me/conversations')).json();
  const id=(Array.isArray(data)?data:data.items)[0].id;
  await page.goto('/me/chats/'+id);
  if(await page.evaluate(()=>matchMedia('(max-width:960px)').matches && !matchMedia('(forced-colors: active), (prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches && (CSS.supports('backdrop-filter','blur(1px)') || CSS.supports('-webkit-backdrop-filter','blur(1px)')))){
    await expect(page.locator('.tg.open > .tg-main')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  }
  const row=page.locator('.tg-context-actions');
  const buttons=row.getByRole('button');
  await expect(buttons).toHaveCount(2);
  const a=await buttons.first().boundingBox(),b=await buttons.last().boundingBox();
  expect(Math.abs(a!.y-b!.y)).toBeLessThanOrEqual(2);
  const out=page.locator('.tg-msg.out').first();
  await expect(out).toBeVisible();
  const outgoing=await out.evaluate(e=>({color:getComputedStyle(e).backgroundColor,image:getComputedStyle(e).backgroundImage}));
  expect(outgoing.color).toBe('rgba(0, 0, 0, 0)');
  expect(outgoing.image).toContain('linear-gradient');
  const stops=[...outgoing.image.matchAll(/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/g)];
  expect(stops.length).toBeGreaterThanOrEqual(2);
  for(const [,r,g,b,alpha] of stops){
    expect(Math.max(Number(r),Number(g),Number(b))).toBeLessThan(80);
    expect(Number(alpha)).toBeGreaterThanOrEqual(.75);
    expect(Number(alpha)).toBeLessThan(1);
  }
  expect(outgoing.image).not.toBe(await page.locator('.tg-msg.in').first().evaluate(e=>getComputedStyle(e).backgroundImage));
  await expect(out.locator('.tg-text')).toHaveCSS('color','rgb(255, 255, 255)');
  await row.getByRole('button',{name:'Оставить отзыв о преподавателе'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Исторический текст остаётся целиком, а обычный ответ сохраняет цитату в этом чате',async({page,baseURL})=>{
  await login(page,'student');
  const list=await (await page.request.get(api+'/me/conversations')).json();
  const {id}=(Array.isArray(list)?list:list.items)[0];
  const history='⇢ Автор тестового архива\nИсходная строка об уроке.';
  const endpoint=api+'/conversations/'+id+'/messages';
  const fixture=await page.request.post(endpoint,{headers:{Origin:baseURL!},data:{text:history}});
  expect(fixture.status(),await fixture.text()).toBe(201);
  await page.goto('/me/chats/'+id);
  const bubble=page.getByRole('log').locator('.tg-msg').filter({hasText:'Исходная строка об уроке.'}).last();
  expect(await bubble.locator('.tg-text').textContent()).toBe(history);
  await bubble.getByRole('button',{name:'Действия с сообщением'}).press('Enter');
  const menu=page.getByRole('menu',{name:'Действия с сообщением'});
  await expect(menu.getByRole('menuitem')).toHaveText(['Ответить','Копировать','Удалить']);
  await menu.getByRole('menuitem',{name:'Ответить'}).click();
  const message='Спасибо за уточнение.';
  await page.getByRole('textbox',{name:'Сообщение',exact:true}).fill(message);
  const response=page.waitForResponse(r=>r.url()===endpoint && r.request().method()==='POST');
  await page.getByRole('button',{name:'Отправить',exact:true}).click();
  expect((await response).status()).toBe(201);
  const quoted=page.getByRole('log').locator('.tg-msg').filter({hasText:message}).last();
  await expect(quoted.locator('.tg-quote')).toContainText('Исходная строка');
  await expect(quoted.locator('.tg-text')).toContainText(message);
  await page.getByRole('button',{name:'Предложить время'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

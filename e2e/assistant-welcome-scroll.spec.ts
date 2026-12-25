import { expect,test,type Locator } from '@playwright/test';
import {login} from './helpers';

async function geometry(thread:Locator,greeting:Locator){
  await expect(greeting).toBeVisible();
  return await thread.evaluate(el=>{
    const box=el.getBoundingClientRect();
    const first=el.querySelector('.as-item')!.getBoundingClientRect();
    return {top:el.scrollTop,firstTop:first.top,threadTop:box.top,overflow:el.scrollHeight-el.clientHeight};
  });
}
for(const size of [{width:320,height:568},{width:844,height:390}]){
  test(`Новый ИИ-разговор ${size.width}: приветствие открыто с начала, отправка ведет к ответу`,async({page,baseURL,browserName})=>{
    test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Локальные демонстрационные данные');
    await page.setViewportSize(size);
    await login(page,'student');
    await page.goto('/me/chats/assistant');
    const thread=page.locator('.as-thread');
    const greeting=thread.getByText(/^Привет! Я ИИ-помощник/);
    const input=page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'});
    await expect(input).toBeVisible();
    await expect(greeting).toBeVisible();
    if(process.env.TOPREPET_WELCOME_PROOF){
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:`${process.env.TOPREPET_WELCOME_PROOF}/welcome-${size.width}-${browserName}.png`,animations:'disabled'});
    }
    await expect.poll(async()=> (await geometry(thread,greeting)).top).toBeLessThanOrEqual(1);
    const before=await geometry(thread,greeting);
    expect(before.firstTop).toBeGreaterThanOrEqual(before.threadTop-1);
    await input.fill('Сколько будет восемь плюс два?');
    await input.press('Enter');
    await expect(thread.locator('.as-item')).toHaveCount(3);
    await expect.poll(()=>thread.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThanOrEqual(2);
    await expect(thread.locator('.as-item.in').last()).toBeInViewport();
    await page.getByRole('button',{name:'Начать новый разговор'}).click();
    await expect(thread.locator('.as-item')).toHaveCount(1);
    await expect.poll(async()=> (await geometry(thread,greeting)).top).toBeLessThanOrEqual(1);
  });
}

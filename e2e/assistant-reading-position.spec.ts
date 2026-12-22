import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('a late assistant answer does not pull the reader away from the earlier explanation',async({page},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated local mock only.');
  test.setTimeout(180000); await login(page,'student','demo',60000);
  await page.goto('/me/chats/assistant');
  await expect(page.locator('.as-thread .tg-text').first()).toBeVisible({timeout:45000});
  await page.evaluate(()=>{
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const t=s.assistant.threads.find((r:{userId:string})=>r.userId===s.sessionUserId);
    const sample=s.assistant.messages.find((m:{threadId:string})=>m.threadId===t.id);
    for(let i=0;i<36;i++) s.assistant.messages.push({...sample,id:'qa-scroll-'+i,role:i%2?'user':'assistant',text:'Задание '+i+'. '+('Сначала разберём пример. '.repeat(5))});
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.reload(); const scroller=page.locator('.as-thread'), content=scroller.locator('.tg-text');
  await expect(content).toHaveCount(37,{timeout:45000});
  await page.evaluate(()=>{
    const real=window.setTimeout.bind(window);
    const held: (()=>void)[]=[];
    const w=window as Window & {releaseDemoReply?:()=>void};
    w.releaseDemoReply=()=>{window.setTimeout=real;for(const cb of held) cb();};
    window.setTimeout=((fn:TimerHandler,ms?:number,...args:unknown[])=>{
      if(typeof fn==='function' && typeof ms==='number' && ms>=300 && ms<=550){held.push(()=>fn(...args));return 0;}
      return real(fn,ms,...args);
    }) as typeof window.setTimeout;
  });
  await page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'}).fill('Покажи пример.');
  await page.getByRole('button',{name:'Отправить',exact:true}).click();
  await expect(content).toHaveCount(38);
  await scroller.evaluate(n=>{n.scrollTop=0;n.dispatchEvent(new Event('scroll'));});
  await page.evaluate(()=>(window as Window & {releaseDemoReply?:()=>void}).releaseDemoReply?.());
  await expect(content).toHaveCount(39,{timeout:45000});
  if(process.env.UX_PHASE==='before') expect(await scroller.evaluate(n=>n.scrollTop)).toBeGreaterThan(300);
  else expect(await scroller.evaluate(n=>n.scrollTop)).toBeLessThan(30);
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/assistant-reading-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
});

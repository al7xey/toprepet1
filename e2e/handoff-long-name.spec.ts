import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect,test} from '@playwright/test';

test('Длинное имя в каталоге и открытой анкете не выталкивает главное действие за край',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Только изолированный локальный каталог');
  const key=randomUUID().slice(0,8),name=('Александра-Елизавета Бережная-Добролюбова Преображенская-Михайловская ').repeat(2).slice(0,120).trim();
  const id=execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',`import os
from django.conf import settings
from accounts.models import User
from tutors.models import Tutor
assert settings._LOCAL_AI_PREVIEW
u=User.objects.create_user(os.environ['KEY']+'@example.invalid',role='tutor')
print(Tutor.objects.create(user=u,name=os.environ['NAME'],status='published',subjects=['Физика'],headline=os.environ['KEY'],durations=[60],price=500).pk)`],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',KEY:key,NAME:name},encoding:'utf8'}).trim().split('\n').at(-1)!;
  for(const width of [320,1024]){
    await page.setViewportSize({width,height:840});await page.goto('/teachers/?query='+key);
    const card=page.locator('a[data-tutor-id="'+id+'"]');await expect(card.getByText(name,{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await card.click();
    const title=page.getByRole('heading',{level:1,name,exact:true});await expect(title).toBeVisible();
    const geometry=await title.evaluate(el=>{
      const r=document.createRange();r.selectNodeContents(el);const b=el.getBoundingClientRect(),lines=Array.from(r.getClientRects());
      const css=getComputedStyle(el);
      return {width:el.clientWidth,scroll:el.scrollWidth,height:el.clientHeight,scrollHeight:el.scrollHeight,overflow:css.overflow,display:css.display,
        whiteSpace:css.whiteSpace,lineClamp:css.webkitLineClamp, parent:el.parentElement?.clientWidth, left:b.left,right:b.right,
        textLeft:Math.min(...lines.map(l=>l.left)),textRight:Math.max(...lines.map(l=>l.right)),page:innerWidth};
    });
    expect(geometry.textLeft,JSON.stringify(geometry)).toBeGreaterThanOrEqual(-1);
    expect(geometry.textRight,JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.page+1);
    if(geometry.overflow!=='visible'){expect(geometry.scroll,JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.width+1);expect(geometry.scrollHeight,JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.height+1);}
    expect(geometry.lineClamp).toBe('none');
    const contact=page.getByRole('button',{name:'Написать',exact:true});
    await contact.scrollIntoViewIfNeeded();await expect(contact).toBeInViewport({ratio:1});
    const reachable=await contact.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));});expect(reachable).toBe(true);
    await contact.click();await expect(page.getByLabel('Ваше сообщение')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  }
});

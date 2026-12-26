import {expect, test} from '@playwright/test';

const links = [
  { title: /^Создать заявку/, icon: '.i-list', path: '/me/requests/new', destination: 'Создать заявку' },
  { title: /^Спросить ИИ/, icon: '.i-chat-round', path: '/assistant', destination: 'ИИ-помощник' },
  { title: /^Тестирование/, icon: '.i-book', path: '/learn', destination: 'Тестирование' },
];

for(const [width,height] of [[320,568],[390,844],[430,932],[768,1024],[1440,900]]) {
  test.describe(`Главная — быстрые действия ${width}×${height}`,()=>{
    test.use({viewport:{width,height},isMobile:width<=760,hasTouch:width<=760});
    test('одни и те же значки и реальные переходы в трех карточках',async({page})=>{
      await page.goto('/');
      const nav=page.getByRole('navigation',{name:'Помощь с учёбой'});
      const search=page.locator('.sky-search');
      await expect(nav.getByRole('link')).toHaveCount(3);
      const n=(await nav.boundingBox())!,s=(await search.boundingBox())!;
      expect(n.y).toBeGreaterThan(s.y+s.height);
      expect(Math.abs(n.width-s.width)).toBeLessThan(2);
      for(const {title,icon,path} of links){
        const action=nav.getByRole('link',{name:title});
        const glyph=action.locator('svg'+icon);
        await expect(glyph).toBeVisible();
        await expect(glyph).toHaveAttribute('aria-hidden','true');
        await expect(action).toHaveAttribute('href',path);
        const metrics=await action.evaluate((el,selector)=>{
          const a=el.getBoundingClientRect(),g=el.querySelector(selector)!.getBoundingClientRect(),label=el.querySelector('span')!.getBoundingClientRect();
          return {radius:getComputedStyle(el).borderTopLeftRadius,a:{x:a.x,y:a.y,right:a.right,bottom:a.bottom,w:a.width,h:a.height},g:{x:g.x,right:g.right,y:g.y,h:g.height,w:g.width},label:{x:label.x,right:label.right,y:label.y,bottom:label.bottom},overflow:el.scrollWidth>el.clientWidth+1,background:getComputedStyle(el).backgroundImage};
        },'svg'+icon);
        const {a,g,label}=metrics;
        expect(g.right).toBeLessThan(label.x);
        expect(g.w).toBeCloseTo(g.h);
        expect(g.w).toBeGreaterThanOrEqual(43.9);
        expect(label.right).toBeLessThanOrEqual(a.right+.5);
        expect(label.y).toBeGreaterThanOrEqual(a.y);
        expect(label.bottom).toBeLessThanOrEqual(a.bottom+.5);
        expect(metrics.overflow).toBe(false);
        if(width<=760){
          expect(metrics.radius).toBe('999px');
          expect(metrics.background).toMatch(/linear-gradient.*rgba/);
          await expect(action.locator('svg.i-right')).toBeHidden();
          await expect(action).toBeInViewport({ratio:1});
          expect(g.w).toBeCloseTo(44,0);
        }
      }
      // Check the real click destinations rather than stopping at hrefs.
      for(const {title,path,destination} of links){
        await nav.getByRole('link',{name:title}).click();
        await expect.poll(()=>new URL(page.url()).pathname.replace(/\/$/,'')).toBe(path);
        await expect(page.getByRole('heading',{name:destination,exact:true}).first()).toBeVisible();
        await page.goBack();
        await expect(nav).toBeVisible();
      }
      await expect(page.getByRole('heading',{name:'Найдите своего репетитора'})).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    });
  });
}

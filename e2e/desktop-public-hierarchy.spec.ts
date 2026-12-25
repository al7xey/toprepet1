import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo data');
const proof=process.env.DESKTOP_PUBLIC_CAPTURE;

for(const width of [1024,1440]){
  test(`Short public pages have a normal desktop footer ${width}px`,async({page},info)=>{
    test.skip(info.project.name!=='desktop','wide public layout');
    await page.setViewportSize({width,height:900});
    for(const [route,title,action,slug] of [
      ['/missing-route','Страница не найдена','На главную','missing'],
      ['/ready','Готовы помочь сейчас','К каталогу','ready'],
      ['/blog','Блог','Перейти к разборам','blog'],
      ['/legal/absent-fixture','Документ не найден','Все документы','legal-missing'],
    ] as const){
      await page.goto(route);
      await expect(page.getByRole('heading',{name:title,exact:true,level:1})).toBeVisible();
      const link=page.getByRole('main').getByRole('link',{name:action,exact:true});
      await expect(link).toBeVisible();
      const footer=page.locator('footer.foot');
      await expect(footer).toBeVisible();
      if(proof)await page.screenshot({path:`${proof}/${slug}-${width}.png`});
      const [end,actionBox]=await Promise.all([footer.boundingBox(),link.boundingBox()]);
      // Footer remains in normal flow near the viewport bottom on short pages,
      // not fixed above content or floating halfway up an empty viewport.
      expect(end!.y+end!.height).toBeGreaterThanOrEqual(790);
      expect(end!.y+end!.height).toBeLessThanOrEqual(900);
      expect(end!.y).toBeGreaterThan(actionBox!.y+actionBox!.height);
      await expectNoHorizontalScroll(page);
    }
    await page.getByRole('main').getByRole('link',{name:'Все документы'}).click();
    await expect(page.getByRole('heading',{name:'Документы',level:1})).toBeVisible();
  });

  test(`Desktop catalogue search aligns with the full result rail ${width}px`,async({page},info)=>{
    test.skip(info.project.name!=='desktop','wide public layout');
    await page.setViewportSize({width,height:900});
    await page.goto('/teachers');
    const result=page.getByRole('region',{name:'Преподаватели',exact:true});
    await expect(result).toHaveAttribute('aria-busy','false');
    const search=page.locator('.catalog-search-main');
    const toolbar=page.locator('.trh-catalog-search');
    await expect(search).toBeVisible();
    if(proof)await page.screenshot({path:`${proof}/catalog-${width}.png`});
    const [bar,outer]=await Promise.all([search.boundingBox(),toolbar.boundingBox()]);
    expect(Math.abs(bar!.x-outer!.x)).toBeLessThan(2);
    expect(bar!.width).toBeGreaterThanOrEqual(outer!.width-2);
    if(width>=1200)expect(Math.abs(outer!.width-Math.min(1490,Math.max(1184,width*.5+530)))).toBeLessThan(8);
    const input=page.getByRole('searchbox');
    await input.fill('Анна');
    await input.press('Enter');
    await expect(result.locator('a[data-tutor-id]')).toHaveCount(1);
    await expect(result.locator('a[data-tutor-id]')).toContainText('Анна Соколова');
    await page.getByRole('button',{name:'Очистить',exact:true}).click();
    await expect(result.locator('a[data-tutor-id]')).toHaveCount(10);
    await expectNoHorizontalScroll(page);
  });

  test(`Catalogue price and lesson duration remain visibly separate ${width}px`,async({page},info)=>{
    test.skip(info.project.name!=='desktop','wide public layout');
    await page.setViewportSize({width,height:900});
    await page.goto('/teachers');
    const card=page.locator('a[data-tutor-id="anna-sokolova"]').first();
    const price=card.locator('.trh-price');
    await expect(price).toContainText(/1\s500\s₽/);
    await expect(price.locator('small').first()).toHaveText('за 60 минут');
    const separation=await price.evaluate(element=>{
      const amount=[...element.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent?.trim());
      const duration=element.querySelector('small')!;
      if(!amount)throw Error('Missing amount');
      const range=document.createRange();range.selectNodeContents(amount);
      const a=range.getBoundingClientRect(),b=duration.getBoundingClientRect();
      return {gap:b.top-a.bottom,amount:parseFloat(getComputedStyle(element).fontSize),duration:parseFloat(getComputedStyle(duration).fontSize)};
    });
    expect(separation.gap).toBeGreaterThanOrEqual(2);
    expect(separation.amount).toBeGreaterThan(separation.duration);
    await expectNoHorizontalScroll(page);
  });
}

import {expect, test} from '@playwright/test';

for (const [width,height] of [[320,568],[390,844],[430,932],[768,1024],[1440,900]]) {
  test(`Анкета из каталога, портрет и белый лист и стеклянные действия до подвала — ${width}×${height}`, async ({page})=>{
    await page.setViewportSize({width,height});
    await page.goto('/teachers/');
    const card=page.locator('.tc.tutor-card--sketch').filter({hasText:'Дмитрий Волков'}).first();
    await expect(card).toBeVisible();
    await card.click();
    await expect(page).toHaveURL(/\/teachers\/dmitry-volkov/);
    const photo=page.locator('.trh-pf-photo'),img=photo.locator('img');
    const main=page.locator('.trh-pf-main'),sheet=page.locator('.trh-pf-sheet');
    const details=page.locator('.trh-pf-details'),contact=page.getByRole('button',{name:'Написать',exact:true});
    await expect(img).toBeVisible();
    await img.evaluate(async e=>{await (e as HTMLImageElement).decode()});
    await expect(img).toHaveCSS('object-fit','cover');
    await expect(contact).toBeInViewport({ratio:1});
    if(width<=760){
      const size=(await photo.boundingBox())!;
      expect(size.height/height).toBeGreaterThan(width===320?.46:.56);
      const hand=await sheet.evaluate(el=>getComputedStyle(el,'::before').content);
      expect(hand).not.toBe('none');
      await expect(sheet).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(details).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(page.locator('.trh-pf-scheduling')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      const material=await main.evaluate(el=>{
        const c=getComputedStyle(el,'::before');
        return {image:c.backgroundImage,background:c.backgroundColor,radius:c.borderTopLeftRadius,bottomRadius:c.borderBottomLeftRadius,start:parseFloat(c.top),pointer:c.pointerEvents};
      });
      expect(material.image).toBe('none');
      expect(material.background).toBe('rgb(255, 255, 255)');
      expect(material.bottomRadius).toBe('0px');
      expect(material.radius).toBe('32px');
      expect(material.pointer).toBe('none');
      expect(Math.abs(material.start-((await sheet.boundingBox())!.y-(await main.boundingBox())!.y))).toBeLessThan(2);
      for(const button of [photo.getByRole('button',{name:'Назад'}),photo.getByRole('button',{name:'Поделиться'})]){
        await expect(button).toBeVisible();
        const b=(await button.boundingBox())!;
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.width).toBeCloseTo(b.height);
        const alpha=await button.evaluate(el=>{const style=getComputedStyle(el);return [...(style.backgroundImage+' '+style.backgroundColor).matchAll(/rgba\([^)]*,\s*([0-9.]+)\)/g)].map(m=>Number(m[1])).filter(a=>a>0)});
        expect(alpha.length).toBeGreaterThan(0);
        expect(Math.max(...alpha)).toBeLessThan(.85);
        expect(Math.min(...alpha)).toBeGreaterThan(.3);
        await expect(button).toHaveCSS('backdrop-filter',/blur/);
        await expect(button).toHaveCSS('box-shadow','none');
      }
      await page.evaluate(()=>scrollBy({top:42,behavior:"instant"}));
      await expect(photo).toHaveCSS('position','sticky');
      await expect.poll(async()=>Math.abs((await photo.boundingBox())!.y)).toBeLessThan(2);
      // The sticky stage ends near the introduction, not near the footer.
      await page.evaluate(()=>scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"}));
      await expect.poll(async()=>{const r=(await photo.boundingBox())!;return r.y+r.height;}).toBeLessThan(0);
      const empty=page.getByText('Пока нет отзывов',{exact:true});
      await expect(empty).toBeVisible();
      // Read all positions in one animation frame; scroll anchoring may move
      // absolute viewport positions while the last review becomes visible.
      await expect.poll(()=>page.evaluate(()=>{
        const body=document.querySelector('.trh-pf-details')!.getBoundingClientRect();
        const main=document.querySelector('.trh-pf-main')!.getBoundingClientRect();
        const reviews=document.querySelector('.pf-review-empty')!.getBoundingClientRect();
        const footer=document.querySelector('.foot')!.getBoundingClientRect();
        return Math.min(body.bottom-reviews.bottom,footer.top-main.bottom);
      })).toBeGreaterThanOrEqual(20);
    }else{
      await expect(page.locator('.trh-pf-portrait-stage')).toHaveCSS('display','contents');
      expect(await main.evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
      await expect(main).toHaveCSS('background-color','rgb(255, 255, 255)');
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    await contact.click();
    await expect(page).toHaveURL(/\/me\/chats\/new.*tutor=dmitry-volkov/);
  });
}

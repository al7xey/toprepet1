import {expect, test, type Page} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

async function stableScroll(page:Page){
  return page.evaluate(()=>new Promise<number>(resolve=>{
    let last=window.scrollY, stable=0;
    const frame=()=>{
      const next=window.scrollY;
      stable=next===last?stable+1:0;last=next;
      if(stable>=10)resolve(last);else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
}

for(const [width,height] of [[320,568],[390,844],[768,1024],[844,390],[1440,900]]) {
  test('Public menu never pushes the page down at '+width+'×'+height,async({page,browserName},info)=>{
    await page.setViewportSize({width,height});await page.goto('/signup/');
    const header=page.locator('.trh-public-nav header');
    const heading=page.getByRole('heading',{level:1});
    await expect(heading).toBeVisible();
    // Capture the stable layout after the local web font, not its temporary
    // fallback metrics while the initial document is still loading.
    await page.evaluate(()=>document.fonts.ready);
    // Prerendered HTML is replaced during hydration. Wait for the real
    // observed header slot and its actual height, not an earlier SSR node.
    await expect.poll(()=>page.locator('.trh-public-nav-slot').evaluate(slot=>{
      const observed=(slot as HTMLElement).style.height;
      const header=slot.querySelector('header');
      return Boolean(observed&&header&&parseFloat(observed)===header.offsetHeight);
    })).toBe(true);
    await expect(heading).toBeVisible();
    const before=await heading.boundingBox(), headRect=await header.boundingBox();
    expect(before).not.toBeNull();expect(headRect).not.toBeNull();
    const scrollBefore=await page.evaluate(()=>window.scrollY);
    const docHeight=await page.evaluate(()=>document.documentElement.scrollHeight);
    const menu=page.getByRole('dialog',{name:'Меню сайта'});
    if(width>960) {
      await expect(page.getByRole('button',{name:'Открыть меню'})).toBeHidden();
      await expect(header.getByRole('navigation')).toBeVisible();
      await expect(menu).toHaveCount(0);await expectNoHorizontalScroll(page);return;
    }
    const trigger=page.getByRole('button',{name:'Открыть меню'});
    await trigger.click();
    await expect(menu).toBeVisible();
    await expect(menu).not.toHaveAttribute('aria-modal','true');
    expect(await menu.evaluate(element=>element.matches(':modal'))).toBe(false);
    await expect(menu).toHaveCSS('pointer-events','none');
    await expect(menu.locator('.trh-menu')).toHaveCSS('backdrop-filter',/blur/);
    await expect(menu).toHaveCSS('position','fixed');
    const panel=menu.locator('.trh-menu');
    const close=menu.getByRole('button',{name:'Закрыть меню'});
    await expect(close).toBeInViewport();
    await expect(panel).toBeInViewport();
    if(info.project.name==='chromium'&&width===390&&process.env.MENU_OVERLAY_CAPTURE)
      await page.screenshot({path:process.env.MENU_OVERLAY_CAPTURE,animations:'disabled'});
    await expect.poll(async()=>{const rect=await heading.boundingBox();return rect?Math.abs(rect.y-before!.y):Infinity;}).toBeLessThan(1.5);
    expect(await header.boundingBox()).toEqual(headRect);
    expect(await page.evaluate(()=>window.scrollY)).toBe(scrollBefore);
    expect(await page.evaluate(()=>document.documentElement.scrollHeight)).toBe(docHeight);
    const viewport=await page.evaluate(()=>({height:window.innerHeight,scrollY:window.scrollY}));
    expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual((headRect?.y??0)+(headRect?.height??0)-1);
    expect((await panel.boundingBox())!.y+(await panel.boundingBox())!.height).toBeLessThanOrEqual(viewport.height+1);
    // If this form fits entirely in a tall viewport, use the actual long
    // catalogue for the scroll assertion rather than skipping it.
    if(docHeight<=height+30){
      await close.click();
      await page.goto('/teachers/');
      await trigger.click();
      await expect(menu).toBeVisible();
    }
    const beforeWheel=await page.evaluate(()=>scrollY);
    // Nonmodal: wheel outside the panel or a normal page scroll must still work.
    if(browserName==='webkit'&&info.project.use.isMobile){
      // Playwright's mobile WebKit does not implement mouse.wheel. Exercise a
      // genuine keyboard page-scroll while the nonmodal close button has focus.
      expect(await page.evaluate(()=>getComputedStyle(document.body).overflowY)).not.toBe('hidden');
      await page.keyboard.press('PageDown');
    }else{
      await page.mouse.move(2,Math.max(1,height-12));
      await page.mouse.wheel(0,200);
    }
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(beforeWheel);
    await expect(menu).toBeVisible();
    await expect(close).toBeInViewport();
    // In landscape, the last entry remains reachable even with constrained menu height.
    await menu.getByRole('link',{name:'Тесты',exact:true}).scrollIntoViewIfNeeded();
    await expect(menu.getByRole('link',{name:'Тесты',exact:true})).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const scrolled=await stableScroll(page);
    if(info.project.use.hasTouch) await trigger.tap(); else await trigger.click();
    await expect(menu).toBeVisible();
    expect(await stableScroll(page)).toBe(scrolled);
    if(info.project.use.hasTouch) await close.tap(); else await close.click();
    await expect(menu).toHaveCount(0);
    expect(await stableScroll(page)).toBe(scrolled);
    await expectNoHorizontalScroll(page);
  });
}

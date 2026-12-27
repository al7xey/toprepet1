import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

// Keep glass optically active while its idle outlines stop competing with text.
// A selected condition retains a stronger edge and all existing filter actions.
test('Публичная шапка и фильтры: светлая кромка, стекло, белая панель', async ({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Найдите своего репетитора'})).toBeVisible();
  const width=page.viewportSize()!.width;
  const header=page.locator('.trh-public-nav>.hdr');
  if(width<=960){
    const color=(node:Element)=>getComputedStyle(node).borderTopColor;
    await expect.poll(()=>header.evaluate(color)).toMatch(/rgba\(255, 255, 255,/);
    await page.getByRole('button',{name:'Открыть меню'}).click();
    const panel=page.getByRole('dialog',{name:'Меню сайта'}).locator('.trh-menu');
    await expect(panel).toBeVisible();
    await expect.poll(()=>panel.evaluate(color)).toMatch(/rgba\(255, 255, 255,/);
    await expect(panel).toHaveCSS('backdrop-filter',/blur/);
    await page.getByRole('button',{name:'Закрыть меню'}).click();
  }
  await page.goto('/teachers/');
  await expect(page.locator('.tutor-card').first()).toBeVisible();
  const rail=page.locator('.trh-chips');
  await expect(rail).toHaveCSS('scrollbar-width','none');
  const heights=await rail.locator('.chipf').evaluateAll(nodes=>nodes.map(el=>Math.round(el.getBoundingClientRect().top)));
  expect(Math.max(...heights)-Math.min(...heights)).toBeLessThanOrEqual(1);
  const filter=page.getByRole('button',{name:'Фильтры',exact:true});
  await expect(filter).toHaveCSS('border-top-color','rgba(47, 50, 58, 0.08)');
  await filter.click();
  const modal=page.getByRole('dialog',{name:'Фильтры',exact:true});
  await expect(modal).toBeVisible();
  await expect(modal).toHaveCSS('background-image',/linear-gradient.*rgba\(255, 255, 255, 0.96\).*rgba\(255, 255, 255, 0.88\)/);
  const subject=modal.getByRole('button',{name:'Математика',exact:true});
  await subject.click();
  await expect(subject).toHaveAttribute('aria-pressed','true');
  await expect(subject).toHaveCSS('box-shadow',/rgb\(48, 49, 57\).*2px inset/);
  await expect(subject).toHaveCSS('box-shadow',/inset/);
  await expect(modal.locator('.trh-fpage-foot button')).toHaveCount(1);
  await modal.getByRole('button',{name:'Применить',exact:true}).click();
  await expect(modal).toHaveCount(0);
  await expect(page).toHaveURL(/subject=/);
  await expectNoHorizontalScroll(page);
});

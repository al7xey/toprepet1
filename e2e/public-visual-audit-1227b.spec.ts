import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

test('Условия поиска по уроку видны в фильтрах и снимаются независимо',async({page})=>{
 await page.goto('/teachers/?durationMin=60&lessonBudgetMax=1800');
 await page.getByRole('button',{name:'Фильтры',exact:true}).click();
 const d=page.getByRole('dialog',{name:'Фильтры',exact:true});
 const reset=d.getByRole('button',{name:'Сбросить'}), apply=d.getByRole('button',{name:'Применить'});
 const a=(await reset.boundingBox())!,b=(await apply.boundingBox())!;
 expect(Math.abs(a.y-b.y)).toBeLessThan(3);expect(b.x).toBeGreaterThan(a.x+a.width);
 await d.getByRole('button',{name:'Убрать бюджет урока'}).click();await apply.click();
 expect(new URL(page.url()).searchParams.get('durationMin')).toBe('60');expect(new URL(page.url()).searchParams.has('lessonBudgetMax')).toBe(false);
 await page.getByRole('button',{name:'Фильтры',exact:true}).click();await d.getByRole('button',{name:'Убрать длительность урока'}).click();await apply.click();
 expect(new URL(page.url()).searchParams.has('durationMin')).toBe(false);
 await expectNoHorizontalScroll(page);
});

test('Прокручивается только один ряд каталога; последний фильтр доступен целиком',async({page})=>{
 await page.goto('/teachers/');const rail=page.locator('.trh-chips');await expect(rail).toBeVisible();
 const items=rail.locator('button.chipf');await expect(items).toHaveCount(6);
 const tops=await items.evaluateAll(nodes=>nodes.map(e=>Math.round(e.getBoundingClientRect().top)));
 expect(Math.max(...tops)-Math.min(...tops)).toBeLessThanOrEqual(1);
 for(const item of await items.all()){
  const style=await item.evaluate(e=>{const ranged=document.createRange();ranged.selectNodeContents(e);const rects=[...ranged.getClientRects()];return {wrap:getComputedStyle(e).whiteSpace,overflow:e.scrollWidth-e.clientWidth,lines:rects.length};});
  expect(style.wrap).toBe('nowrap');expect(style.overflow).toBeLessThanOrEqual(1);
 }
 await rail.evaluate(e=>e.scrollLeft=e.scrollWidth);const last=items.last();const b=(await last.boundingBox())!,r=(await rail.boundingBox())!;
 expect(b.x).toBeGreaterThanOrEqual(r.x-1);expect(b.x+b.width).toBeLessThanOrEqual(r.x+r.width+1);
 await last.click();await expect(last).toHaveAttribute('aria-pressed','true');await expectNoHorizontalScroll(page);
});

test('Меню не сдвигает главную, форма регистрации не дублирует вход',async({page})=>{
 await page.goto('/');const h=page.getByRole('heading',{name:'Найдите своего репетитора'});await expect(h).toBeVisible();
 const burger=page.getByRole('button',{name:'Открыть меню'});if(await burger.isVisible()){
  await page.evaluate(()=>document.fonts.ready);
  await expect.poll(async()=>{const a=(await h.boundingBox())!.y;await page.waitForTimeout(100);return Math.abs((await h.boundingBox())!.y-a);}).toBeLessThan(.25);
  const before=(await h.boundingBox())!;await burger.click();await expect.poll(async()=>Math.abs((await h.boundingBox())!.y-before.y)).toBeLessThan(1);
  await page.evaluate(()=>window.scrollTo({top:200,behavior:'instant'}));await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Закрыть меню'}).click();
 }
 await page.goto('/signup');await expect(page.getByRole('heading',{name:'Регистрация'})).toBeVisible();
 await expect(page.locator('.hdr').getByRole('link',{name:'Войти',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Создать аккаунт'})).toBeVisible();await expectNoHorizontalScroll(page);
});

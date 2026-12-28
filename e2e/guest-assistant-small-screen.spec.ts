import { expect, test } from '@playwright/test';

test('гостевой помощник: узкий экран не обрезает подсказку и не растягивает короткий пример', async ({page}) => {
  await page.setViewportSize({width:320,height:844});
  await page.goto('/assistant/');
  const box=page.getByRole('textbox',{name:'Сообщение помощнику'});
  const example=page.getByRole('button',{name:'Как найти процент от числа?'});
  await expect(example).toBeEnabled();
  await page.evaluate(()=>document.fonts.ready);
  expect(await box.evaluate(el=>{
    const f=el as HTMLTextAreaElement;
    const c=getComputedStyle(f);
    const ctx=document.createElement('canvas').getContext('2d')!;
    ctx.font=c.fontSize+' '+c.fontFamily;
    return ctx.measureText(f.placeholder).width <= f.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight);
  })).toBe(true);
  // The prompt card now has a title plus a deliberate second text row.
  // Its short title should fit as a single line; the description can wrap.
  await expect(example.getByText('Как найти процент от числа?', {exact:true})).toBeVisible();
  expect(await example.getByText('Проценты от числа', {exact:true}).evaluate(el=>{
    const range=document.createRange(); range.selectNodeContents(el);
    return new Set([...range.getClientRects()].filter(r=>r.width>0 && r.height>0).map(r=>Math.round(r.top))).size;
  })).toBe(1);
  expect((await example.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await example.click();
  await expect(box).toHaveValue('Как найти процент от числа?');
  await expect(page.locator('.guest-message')).toHaveCount(0);
});

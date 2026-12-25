import {expect,test} from '@playwright/test';

const loopback=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [1440,768,390]) {
 test('Публичная форма: иерархия необязательных полей '+width,async({page,baseURL})=>{
  test.skip(!loopback.test(baseURL??'')||Boolean(process.env.E2E_API_URL),'Public static demo only');
  await page.setViewportSize({width,height:width===1440?900:width===768?1024:844});
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await page.goto('/me/requests/new');
  await expect(page.getByRole('heading',{name:'Создать заявку',exact:true})).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const time=page.getByRole('heading',{name:'Удобное время',exact:true});
  const budget=page.getByRole('heading',{name:'Бюджет за урок, ₽',exact:true});
  await expect(time).toBeVisible();
  await expect(budget).toBeVisible();
  const measure=async (heading:typeof time)=>{
   const row=heading.locator('..');
   await expect(row).toHaveClass(/p-request-field-title/);
   await expect(row.getByText('Необязательно',{exact:true})).toBeVisible();
   return row.evaluate(el=>{
    const title=el.querySelector('h3')!, note=el.querySelector('span')!;
    const t=getComputedStyle(title),n=getComputedStyle(note);
    const a=title.getBoundingClientRect(),b=note.getBoundingClientRect(),r=el.getBoundingClientRect();
    return {titleSize:parseFloat(t.fontSize),titleWeight:t.fontWeight,noteSize:parseFloat(n.fontSize),noteWeight:n.fontWeight,noteColor:n.color,
     inside:a.left>=r.left-1&&b.right<=r.right+1,
     separate:a.right<=b.left+1||a.bottom<=b.top+1};
   });
  };
  const timeInfo=await measure(time),budgetInfo=await measure(budget);
  expect(timeInfo).toEqual(budgetInfo);
  expect(timeInfo.titleSize).toBeGreaterThan(timeInfo.noteSize);
  expect(timeInfo.inside).toBe(true);
  expect(timeInfo.separate).toBe(true);
  await expect(page.getByText('Правый край — без лимита. Точный предел — в поле.',{exact:true})).toBeVisible();
  await time.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  if(process.env.REQUEST_BOTTOM_CAPTURE)await page.screenshot({path:process.env.REQUEST_BOTTOM_CAPTURE+'-'+width+'.png'});
 });
}

import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('переключатель уроков сохраняет положение между предстоящими и прошедшими',async ({page,baseURL},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное демо с готовой неподтверждённой записью');
  const origin=new URL(baseURL!).origin;
  await page.route(url=>/^https?:$/.test(url.protocol) && url.origin!==origin,route=>route.abort());
  await login(page,'tutor');
  await page.goto('/tutor/lessons');
  const main=page.getByRole('main');
  const tabs=main.getByRole('tablist');
  const pending=main.getByRole('heading',{name:'Ждут подтверждения',exact:true});
  const tabBounds=async ()=>Promise.all((await tabs.getByRole('tab').all()).map(item=>item.boundingBox()));
  const weight = (tab: typeof upcoming) => tab.evaluate(button => {
    const label = button.querySelector('.trk-tab-text') ?? button;
    return Number(getComputedStyle(label).fontWeight);
  });
  const ready=main.getByRole('heading',{name:'Готов помочь сейчас',exact:true});
  const upcoming=tabs.getByRole('tab',{name:'Предстоящие',exact:true});
  const past=tabs.getByRole('tab',{name:'Прошедшие',exact:true});
  await pending.waitFor({state:'visible'});
  await expect(ready).toBeVisible();
  expect(await ready.evaluate(node=>Boolean(node.compareDocumentPosition(document.querySelector('main .trk-list.ll-fit')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await page.evaluate(()=>document.fonts.ready);
  await expect(upcoming).toHaveAttribute('aria-selected','true');
  const first=(await tabs.boundingBox())!;
  const buttonsBefore=await tabBounds();
  const shot=async (state:string)=>{
    if(process.env.TOPREPET_LESSON_TAB_PROOF) await page.screenshot({path:`${process.env.TOPREPET_LESSON_TAB_PROOF}-${info.project.name}-${state}.png`,animations:'disabled'});
  };
  await shot('upcoming');
  await main.getByRole('button',{name:'30 минут',exact:true}).click();
  await expect(main.getByText(/^Включено до/)).toBeVisible();
  const activeWeightBefore = await weight(upcoming);
  const inactiveWeightBefore = await weight(past);
  if (info.project.name==='phone') await past.tap(); else await past.press('Enter');
  await expect(past).toHaveAttribute('aria-selected','true');
  await expect(pending).toHaveCount(0);
  await expect(ready).toHaveCount(0);
  const second=(await tabs.boundingBox())!;
  const buttonsAfter=await tabBounds();
  await expect(tabs.locator('.trk-seg-pill')).toBeVisible();
  // At fractional desktop zoom, engines can round scrollWidth and clientWidth in opposite directions.
  // An integer difference of one can be rounding; still require each measured label to fit its own button.
  const labelsFit=await tabs.evaluate(el=>el.scrollWidth-el.clientWidth<2 && [...el.querySelectorAll('button')].every(button=>{
    const range=document.createRange();
    range.selectNodeContents(button);
    const text=range.getBoundingClientRect();
    const box=button.getBoundingClientRect();
    return text.left>=box.left-.5 && text.right<=box.right+.5;
  }));
  expect(labelsFit).toBe(true);
  await shot('past');
  const activeWeightAfter = await weight(past);
  const inactiveWeightAfter = await weight(upcoming);
  await upcoming.press('Enter');
  await expect(upcoming).toHaveAttribute('aria-selected','true');
  await expect(pending).toBeVisible();
  await expect(main.getByText(/^Включено до/)).toBeVisible();
  await main.getByRole('button',{name:'Выключить',exact:true}).click();
  await expect(main.getByRole('button',{name:'30 минут',exact:true})).toBeVisible();
  await expectNoHorizontalScroll(page);
  expect(activeWeightBefore).toBeGreaterThan(inactiveWeightBefore);
  expect(activeWeightAfter).toBe(activeWeightBefore);
  expect(inactiveWeightAfter).toBe(inactiveWeightBefore);
  expect(Math.abs(second.x-first.x)).toBeLessThan(2);
  expect(Math.abs(second.y-first.y)).toBeLessThan(2);
  expect(Math.abs(second.width-first.width)).toBeLessThan(2);
  expect(Math.abs(second.height-first.height)).toBeLessThan(2);
  for(const [index,before] of buttonsBefore.entries()){
    const after=buttonsAfter[index];
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    for(const key of ['x','y','width','height'] as const) expect(Math.abs(after![key]-before![key]),`кнопка ${index+1}: ${key}`).toBeLessThan(2);
  }
});

test('скрытая анкета не включает новую отметку, но действующую можно выключить', async({page,baseURL},info)=>{
  test.skip(info.project.name!=='desktop'||Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированная демоверсия');
  await login(page,'tutor');
  await page.goto('/tutor/lessons');
  await page.getByRole('button',{name:'30 минут',exact:true}).click();
  await expect(page.getByText(/^Включено до/)).toBeVisible();
  await page.goto('/tutor/profile');
  await page.getByRole('button',{name:'Скрыть анкету',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Скрыть анкету',exact:true}).click();
  await expect(page.getByRole('button',{name:'Возобновить показ',exact:true})).toBeVisible();
  await page.goto('/tutor/lessons');
  await expect(page.getByText('Показ зависит от видимости вашей анкеты.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Выключить',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Готов помочь сейчас'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'30 минут',exact:true})).toHaveCount(0);
  await page.goto('/tutor/profile');
  await page.getByRole('button',{name:'Возобновить показ',exact:true}).click();
  await expect(page.getByRole('button',{name:'Скрыть анкету',exact:true})).toBeVisible();
  await page.goto('/tutor/lessons');
  await expect(page.getByRole('button',{name:'30 минут',exact:true})).toBeVisible();
});

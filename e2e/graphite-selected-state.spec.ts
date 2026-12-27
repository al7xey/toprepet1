import {test, expect, type Locator} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const graphite=/rgb\(48, 49, 57\) 0px 0px 0px 2px inset/;
async function chosen(active:Locator,idle:Locator){
  await expect(active).toHaveCSS('box-shadow',graphite);
  await expect(idle).not.toHaveCSS('box-shadow',graphite);
  await expect(active).toHaveCSS('outline-style','none');
}
test('Сегмент выбора роли: один графитовый край, оптика сохраняется',async({page})=>{
  await page.goto('/signup');
  const first=page.getByRole('tab',{name:'Хочу учиться',exact:true}), second=page.getByRole('tab',{name:'Хочу преподавать',exact:true});
  await second.click();await second.blur();
  await expect(second).toHaveAttribute('aria-selected','true');await chosen(second,first);
  await expect(page.locator('.trk-seg-pill')).toHaveCSS('backdrop-filter',/blur/);
  await expect(page.locator('.trk-seg-pill')).not.toHaveCSS('box-shadow',graphite);
  await second.press('ArrowLeft');await expect(first).toHaveAttribute('aria-selected','true');await expect(first).toBeFocused();
  await expect(first).toHaveCSS('outline-style','solid');
  await expect(first).not.toHaveCSS('box-shadow',graphite);
  await expect(second).not.toHaveCSS('box-shadow',graphite);
  if(await page.evaluate(()=>matchMedia('(prefers-contrast:no-preference)').matches)){
    await page.emulateMedia({contrast:'more'});
    if(await page.evaluate(()=>matchMedia('(prefers-contrast:more)').matches)){
      await second.click();await second.blur();
      await expect(second).toHaveAttribute('aria-selected','true');
      await expect(second).toHaveCSS('outline-style','solid');
      await expect(second).toHaveCSS('box-shadow','none');
    }
  }
  await expectNoHorizontalScroll(page);
});
test('Тарифный выбор: только активная роль имеет графитовый край',async({page})=>{
  await page.goto('/pricing/');
  const student=page.getByRole('link',{name:'Ученику',exact:true}),tutor=page.getByRole('link',{name:'Репетитору',exact:true});
  await chosen(student,tutor);
  await tutor.click();await expect(tutor).toHaveAttribute('aria-current','location');
  await chosen(tutor,student);
  await expectNoHorizontalScroll(page);
});

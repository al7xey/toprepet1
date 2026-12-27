import {expect, test, type Locator} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({browserName:'webkit'});

async function matte(locator: Locator, color='rgb(255, 255, 255)', pseudo?:string) {
  await expect(locator).toBeVisible();
  await expect.poll(()=>locator.evaluate((node,pseudo)=>{
    const css=getComputedStyle(node,pseudo);
    return {background:css.backgroundColor,image:css.backgroundImage,blur:css.backdropFilter};
  },pseudo)).toEqual({background:color,image:'none',blur:'none'});
}

test('Главная, каталог и все модальные фильтры: непрозрачный белый, без градиентов и размытия',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Найдите своего репетитора'})).toBeVisible();
  await matte(page.locator('.wash.trh-page'));
  await matte(page.locator('.trh-public-nav>.hdr'));
  await matte(page.locator('.sky-search'));
  await matte(page.getByRole('button',{name:'Найти репетитора'}),'rgb(48, 49, 57)');
  await expect(page.locator('[data-glass-host]')).toHaveCount(0);
  const burger=page.getByRole('button',{name:'Открыть меню'});
  if(await burger.isVisible()){
    const heading=page.getByRole('heading',{name:'Найдите своего репетитора'});
    const top=(await heading.boundingBox())!.y;
    await burger.click();await matte(page.locator('.trh-menu-frame[open] .trh-menu'));
    expect(Math.abs((await heading.boundingBox())!.y-top)).toBeLessThan(2);
    await page.getByRole('button',{name:'Закрыть меню'}).click();
  }
  await page.goto('/teachers/');
  await expect(page.getByRole('region',{name:'Преподаватели',exact:true})).toHaveAttribute('aria-busy','false');
  await matte(page.locator('.tutor-card').first());
  await matte(page.locator('.catalog-search-main'));
  const rail=page.locator('.trh-chips');
  await expect(rail).toHaveCSS('scrollbar-width','none');
  const tops=await rail.locator('button.chipf').evaluateAll(nodes=>nodes.map(el=>Math.round(el.getBoundingClientRect().top)));
  expect(Math.max(...tops)-Math.min(...tops)).toBeLessThanOrEqual(1);
  for(const [trigger,name] of [['Фильтры','Фильтры'],['Цена','Цена'],['Предмет','Предмет'],['Сортировка:','Сортировка']]){
    const button=trigger==='Сортировка:'?page.getByRole('button',{name:/Сортировка:/}):page.getByRole('button',{name:trigger,exact:true});
    await button.click();
    const modal=page.getByRole('dialog',{name,exact:true});
    await matte(modal);
    await expect.poll(()=>modal.evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter)).toBe('none');
    await expect(modal.locator('.trh-fpage-foot button')).toHaveCount(1);
    await matte(modal.locator('.trh-fpage-foot button'),'rgb(48, 49, 57)');
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  }
  await expectNoHorizontalScroll(page);
});

test('Анкета, календарь и авторизация остаются цельными белыми поверхностями',async({page})=>{
  await page.goto('/teachers/dmitry-volkov/');
  await expect(page.locator('#tutor-name')).toHaveText('Дмитрий Волков');
  const phone=(page.viewportSize()?.width??1440)<=760;
  if(phone)await matte(page.locator('.trh-pf-main'),'rgb(255, 255, 255)','::before');
  else await matte(page.locator('.trh-pf-main'));
  await matte(page.locator('.trh-pf-scheduling'));
  await page.getByRole('button',{name:'Расписание',exact:true}).click();
  const slots=page.getByRole('region',{name:'Расписание занятий',exact:true});
  await expect(slots).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.locator('footer.foot').scrollIntoViewIfNeeded();
  await matte(page.locator('footer.foot'));
  await page.goto('/signup');
  await expect(page.getByRole('heading',{name:'Регистрация'})).toBeVisible();
  await matte(page.locator('.trk-auth-card'));
  await matte(page.locator('.trk-input-box').first());
  await matte(page.getByRole('button',{name:'Создать аккаунт'}),'rgb(48, 49, 57)');
  await expectNoHorizontalScroll(page);
});

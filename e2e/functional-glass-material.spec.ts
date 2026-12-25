import {expect,test} from '@playwright/test';
import {lightGlass} from './glass-material-assert';

for (const width of [320,390,1440]) test('Functional glass is lighter and clear without dark outlines at '+width,async({page})=>{
  await page.setViewportSize({width,height:844});await page.goto('/');
  const search=page.locator('.sky-search');
  expect(await lightGlass(search)).toBeGreaterThan(240);
  if(width<961){
    const button=page.getByRole('button',{name:'Открыть меню'});
    await lightGlass(button);await button.click();
    const menu=page.getByRole('dialog',{name:'Меню сайта'});
    const panel=menu.locator('.trh-menu'),lens=panel.locator('.trh-menu-lens');
    const panelLight=await lightGlass(panel), lensLight=await lightGlass(lens);
    expect(lensLight-panelLight).toBeGreaterThan(5);
    await expect(menu.getByRole('link',{name:'Главная',exact:true})).toHaveCSS('filter','none');
  }
  await page.goto('/teachers/');
  expect(await lightGlass(page.locator('.catalog-search-main'))).toBeGreaterThan(240);
  await page.goto('/signup/');
  const rail=page.getByRole('tablist'),lens=rail.locator('.trk-seg-pill');
  const railLight=await lightGlass(rail),lensLight=await lightGlass(lens);
  expect(lensLight-railLight).toBeGreaterThan(12);
  for(const label of ['Имя','Почта','Пароль']){
    const field=page.getByLabel(label,{exact:true}).locator('xpath=ancestor::div[contains(@class,"trk-input-box")]');
    expect(await lightGlass(field)).toBeGreaterThan(240);
  }
  await page.getByRole('tab',{name:'Хочу преподавать'}).click();
  await expect(page.getByRole('tab',{name:'Хочу преподавать'})).toHaveAttribute('aria-selected','true');
  await lightGlass(lens);
});

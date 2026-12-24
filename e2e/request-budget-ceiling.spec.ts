import {expect,test} from '@playwright/test';
import {login} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test('Ручной потолок 10 000 ₽ не отменяет строгий бюджет',async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  await login(page,'student');
  await page.goto('/me/requests/new');
  const upper=page.getByRole('spinbutton',{name:'До, ₽',exact:true});
  await upper.fill('10000');
  await upper.blur();
  if(process.env.UX_EVIDENCE){await upper.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'})); await page.screenshot({path:process.env.UX_EVIDENCE+'/budget-'+test.info().project.name+'.png'});}
  await expect(upper).toHaveValue('10000');
  await page.getByRole('button',{name:/Строго до/}).click();
  await page.getByRole('combobox',{name:'Длительность урока для бюджета'}).selectOption('60');
  await page.reload();
  await expect(upper).toHaveValue('10000');
  await expect(page.getByRole('button',{name:/Строго до/})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('combobox',{name:'Длительность урока для бюджета'})).toHaveValue('60');
  const slider=page.getByRole('slider',{name:'Бюджет до',exact:true});
  await slider.press('ArrowLeft');
  await slider.press('End');
  await expect(upper).toHaveValue('');
  await expect(slider).toHaveAttribute('aria-valuetext','Без лимита');
  await expect(page.getByRole('button',{name:/Строго до/})).toHaveCount(0);
});

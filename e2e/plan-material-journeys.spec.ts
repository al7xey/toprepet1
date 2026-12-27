import {test, expect} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

test('Тарифы: разные материалы и прямой переход к цене без обхода Free',async({page})=>{
  await page.goto('/pricing/');
  const student=page.getByRole('region',{name:'Ученику',exact:true});
  const free=student.getByRole('article').first(),plus=student.getByRole('article').last();
  await expect(free).toBeVisible();
  expect(await plus.evaluate(el=>getComputedStyle(el).backgroundImage)).not.toBe(await free.evaluate(el=>getComputedStyle(el).backgroundImage));
  await expect(plus.getByRole('heading',{name:/Plus.*199 ₽.*30 дней/})).toBeVisible();
  if(await page.evaluate(()=>matchMedia('(max-width:760px)').matches)) {
    await student.getByRole('link',{name:'К Plus за 199 ₽',exact:true}).click();
    await expect(plus.getByRole('heading')).toBeFocused();
    await expect(page).toHaveURL(/#plan-plus$/);
    await expect(page.getByRole('link',{name:'Ученику',exact:true})).toHaveAttribute('aria-current','location');
  }
  await expectNoHorizontalScroll(page);
});

test('Посещение условий из тарифов сохраняет путь к сравнению своего плана',async({page})=>{
  await login(page,'student');
  await page.goto('/pricing/#pricing-student');
  await page.getByRole('link',{name:'Условия Plus',exact:true}).click();
  const back=page.getByRole('link',{name:'К сравнению тарифов',exact:true});
  await expect(back).toHaveAttribute('href','/pricing/#pricing-student');
  await back.click();await expect(page).toHaveURL(/#pricing-student$/);
  await expect(page.getByRole('region',{name:'Ученику',exact:true}).getByRole('article').first()).toBeInViewport();
});

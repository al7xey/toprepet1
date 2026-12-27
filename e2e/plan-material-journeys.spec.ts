import {test, expect} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

test('Тарифы: отдельные стеклянные карточки на исходном цветном холсте и прямой переход к цене',async({page})=>{
  await page.goto('/pricing/');
  const student=page.getByRole('region',{name:'Ученику',exact:true});
  const free=student.getByRole('article').first(),plus=student.getByRole('article').last();
  await expect(free).toBeVisible();
  const surface=student.getByRole('region',{name:'Сравнение планов'});
  expect(await surface.evaluate(el=>getComputedStyle(el).backgroundImage)).toBe('none');
  for(const plan of [free,plus]) {
    const material=await plan.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,image:getComputedStyle(el).backgroundImage,blur:getComputedStyle(el).backdropFilter}));
    expect(material.image).toContain('gradient');
    expect(material.blur).toContain('blur');
  }
  await expect(free.locator('.plan-feature-list li')).toHaveCount(6);
  await expect(plus.locator('.plan-feature-list li')).toHaveCount(7);
  await expect(plus.locator('.plan-feature-list li').last()).toHaveText('Все из Free');
  const tutor=page.getByRole('region',{name:'Репетитору',exact:true});
  await expect(tutor.getByRole('article').first().locator('.plan-feature-list li')).toHaveCount(6);
  await expect(tutor.getByRole('article').last().locator('.plan-feature-list li')).toHaveCount(8);
  await expect(tutor.getByRole('article').last().locator('.plan-feature-list li').last()).toHaveText('Все из Free');
  const palette=await plus.evaluate(el=>({bg:getComputedStyle(el).backgroundImage,ink:getComputedStyle(el.querySelector('.plan-price')!).color,cta:getComputedStyle(el.querySelector('.btn')!).color}));
  expect(palette.bg).toContain('rgba(83, 85, 94, 0.88)');
  expect(palette.ink).toBe('rgb(248, 248, 251)');
  expect(palette.cta).toBe('rgb(36, 36, 40)');
  expect(await plus.locator('.plan-chip').evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe(await free.locator('.plan-chip').evaluate(el=>getComputedStyle(el).backgroundColor));
  expect(await plus.evaluate(el=>getComputedStyle(el).borderColor)).not.toBe(await free.evaluate(el=>getComputedStyle(el).borderColor));
  expect(await page.locator('.tr').first().evaluate(el=>getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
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
  await page.getByRole('link',{name:'Оформить Plus',exact:true}).click();
  const back=page.getByRole('link',{name:'К сравнению тарифов',exact:true});
  await expect(back).toHaveAttribute('href','/pricing/#pricing-student');
  await back.click();await expect(page).toHaveURL(/#pricing-student$/);
  await expect(page.getByRole('region',{name:'Ученику',exact:true}).getByRole('article').first()).toBeInViewport();
});

test('Ссылка на старый заказ без сервера не маскируется витриной по сегодняшней цене',async({page})=>{
  test.skip(!!process.env.E2E_API_URL,'Проверяем статическую демонстрационную версию');
  await login(page,'student');
  await page.goto('/checkout/unavailable-order?product=plus');
  await expect(page.getByRole('heading',{name:'Не удалось открыть этот заказ'})).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('199 ₽');
  await expect(page.getByRole('main').getByRole('link',{name:'Доступ и история заказов'})).toHaveAttribute('href','/account/subscription?product=plus');
});

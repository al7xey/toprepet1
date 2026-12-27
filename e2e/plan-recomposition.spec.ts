import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});

test('Стоимость и векторные иллюстрации тарифов не спорят с текстом и действиями',async({page})=>{
  await page.goto('/pricing/');
  const cards=page.locator('.account-pricing-card');
  await expect(cards).toHaveCount(4);
  for(const [i,product] of [[0,'free'],[1,'plus'],[2,'free'],[3,'pro']] as const){
    const card=cards.nth(i), price=card.locator('.plan-price'), emblem=card.locator('.plan-emblem svg'), link=card.getByRole('link');
    await expect(emblem).toBeVisible();
    await expect(card).toHaveClass(new RegExp('plan-surface--'+product));
    const geometry=await card.evaluate(el=>{
      const p=el.querySelector<HTMLElement>('.plan-price')!,em=el.querySelector<HTMLElement>('.plan-emblem')!,link=el.querySelector<HTMLElement>('.btn')!;
      const priceSize=parseFloat(getComputedStyle(p).fontSize),period=p.querySelector('small');
      return {overflow:el.scrollWidth-el.clientWidth,priceSize,periodSize:period?parseFloat(getComputedStyle(period).fontSize):0,
        art:em.getBoundingClientRect().width,button: link.getBoundingClientRect().height,nowrap:getComputedStyle(link).whiteSpace};
    });
    expect(geometry.overflow).toBeLessThanOrEqual(1);
    expect(geometry.art).toBeGreaterThanOrEqual(44);
    expect(geometry.priceSize).toBeGreaterThan(geometry.periodSize+7);
    expect(geometry.button).toBeGreaterThanOrEqual(44);
    expect(geometry.nowrap).toBe('nowrap');
    await expect(price).toContainText(product==='free'?'Бесплатно':product==='plus'?'199 ₽':'499 ₽');
    await expect(link).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
  if((page.viewportSize()?.width??0)>=1200){
    const first=await cards.first().boundingBox();expect(first!.y).toBeLessThanOrEqual(330);
    const firstButtons=await cards.locator('.btn').all();
    const a=await firstButtons[0].boundingBox(),b=await firstButtons[1].boundingBox();
    expect(Math.abs(a!.y-b!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(a!.width-b!.width)).toBeLessThanOrEqual(2);
    const group=(await page.locator('.account-pricing-groups').boundingBox())!, rail=(await page.locator('.plan-page').boundingBox())!;expect(Math.abs(group.width-rail.width)).toBeLessThanOrEqual(2);
    expect(a!.y+a!.height).toBeLessThan(page.viewportSize()!.height);
  }
  await expect(page.locator('.account-pricing-note')).toContainText('0% комиссии за уроки');
  await expect(page.locator('.account-pricing-note')).toContainText('без карты и автосписаний');
});

test('Главная: сравнение без оформления и единая геометрия тарифов',async({page})=>{
  await page.goto('/');
  const block=page.getByRole('region',{name:'Тарифы',exact:true});
  await expect(block.locator('.plan-surface')).toHaveCount(2);
  await expect(block.locator('.plan-feature-list')).toHaveCount(2);
  await expect(block.locator('.plan-emblem svg')).toHaveCount(2);
  const student=block.getByRole('tab',{name:'Ученику'}),tutor=block.getByRole('tab',{name:'Репетитору'});
  await student.scrollIntoViewIfNeeded();
  if(await page.evaluate(()=>matchMedia('(pointer:fine)').matches)){
    const from=(await student.boundingBox())!,to=(await tutor.boundingBox())!;
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();
    await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:10});await page.mouse.up();
    await expect(tutor).toHaveAttribute('aria-selected','true');
  }else await tutor.click();
  await expect(block).toContainText('499 ₽');
  await expect(block).toContainText('Отклики со своей ценой');
  await expect(block.getByRole('link')).toHaveCount(1);
  await expectNoHorizontalScroll(page);
  await block.getByRole('link',{name:/Сравнить тарифы/}).click();
  await expect(page).toHaveURL(/#pricing-tutor$/);
  const heading=page.getByRole('heading',{name:'Репетитору',exact:true});
  const belowHeader=()=>page.evaluate(()=>{const h=document.querySelector('#pricing-tutor')!.getBoundingClientRect(),nav=document.querySelector('.trh-public-nav header')!.getBoundingClientRect();return h.top-nav.bottom});
  await expect(heading).toBeInViewport();await expect.poll(belowHeader).toBeGreaterThanOrEqual(0);
});

test('Отдельное предложение Plus содержит ту же цену и иконку без действия покупки',async({page})=>{
  test.skip(!!process.env.E2E_API_URL,'Публичная сборка без платежного сервера');
  await login(page,'student');
  await page.goto('/account/subscription?product=plus');
  const surface=page.locator('.p-access-offer');
  await expect(surface.locator('.plan-price')).toHaveText('199 ₽ за 30 дней');
  await expect(surface.locator('.plan-emblem svg')).toBeVisible();
  const disclosure=surface.locator('summary');await expect(disclosure.locator('.i')).toBeVisible();
  await disclosure.click();await expect(surface.getByRole('list',{name:'Возможности Plus'})).toBeVisible();
  await disclosure.click();await expect(surface.getByRole('list',{name:'Возможности Plus'})).not.toBeVisible();
  await expect(surface.getByRole('button',{name:/купить|оформить/i})).toHaveCount(0);
  await expect(surface.getByRole('link',{name:'Найти репетитора'})).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('Якорь сравнения сохраняет фокус без черной рамки после касания, а клавиатура видит фокус',async({page})=>{
  await page.goto('/pricing/');
  const jumps=page.getByRole('navigation',{name:'Тарифы по роли'}), tutor=jumps.getByRole('link',{name:'Репетитору',exact:true});
  await tutor.click();
  const heading=page.getByRole('heading',{name:'Репетитору',exact:true});
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAttribute('data-plan-pointer-focus','');
  expect(await heading.evaluate(el=>getComputedStyle(el).outlineStyle)).toBe('none');
  await page.goto('/pricing/');
  await tutor.focus();await tutor.press('Enter');
  await expect(heading).toBeFocused();await expect(heading).not.toHaveAttribute('data-plan-pointer-focus','');
  await expect(heading).toBeInViewport();
});

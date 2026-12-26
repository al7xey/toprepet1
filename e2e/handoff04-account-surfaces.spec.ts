import {expect, test} from '@playwright/test';
import {login} from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Тарифы: бесплатный и платный вариант для каждой роли, отклики только с Pro', async ({page}) => {
  await page.goto('/pricing');
  const pupil = page.getByRole('region', {name: 'Ученику'});
  const tutor = page.getByRole('region', {name: 'Репетитору'});
  const cards = page.getByRole('article').filter({has:page.getByRole('heading', {level:3})});
  await expect(cards).toHaveCount(4);
  await expect(pupil.getByRole('heading', {name:'Free · Бесплатно'})).toBeVisible();
  await expect(tutor.getByRole('heading', {name:'Free · Бесплатно'})).toBeVisible();
  await expect(pupil.getByRole('heading',{name:/^Plus.*199 ₽/})).toBeVisible();
  await expect(tutor.getByRole('heading',{name:/^Pro.*499 ₽/})).toBeVisible();
  await expect(pupil.getByText('10 текстовых ответов ИИ в день')).toBeVisible();
  await expect(pupil.getByText('Одна активная заявка на поиск репетитора')).toBeVisible();
  await expect(tutor.getByText('Просмотр заявок учеников без отправки новых откликов')).toBeVisible();
  await expect(tutor.getByText('Только с Pro: отклики на заявки учеников со своей ценой и сообщением')).toBeVisible();
  for (const [i,product] of [[1,'plus'],[3,'pro']] as const) {
    await expect(cards.nth(i).getByRole('link')).toHaveAttribute('href','/account/subscription?product='+product);
    await expect(cards.nth(i).getByRole('listitem').last()).toHaveText('Все возможности Free');
  }
  const boxes = await cards.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect(); return {top:r.top,left:r.left,right:r.right,bottom:r.bottom};}));
  const width = await page.evaluate(()=>document.documentElement.clientWidth);
  if(width>=761){
    for(const box of boxes){expect(box.left).toBeGreaterThanOrEqual(0);expect(box.right).toBeLessThanOrEqual(width+1);}
    for(const i of [0,2]){
      expect(Math.abs(boxes[i+1].top-boxes[i].top)).toBeLessThanOrEqual(1);
      expect(boxes[i+1].left).toBeGreaterThan(boxes[i].right);
    }
    expect(boxes[2].top).toBeGreaterThan(Math.max(boxes[0].bottom, boxes[1].bottom));
  }else{
    for(const region of [pupil, tutor]){
      const rail=region.getByRole('region',{name:'Сравнение планов'});
      expect(await rail.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      const link = rail.getByRole('link', {name: /^Условия/});
      const [free, paid] = await region.getByRole('article').all();
      const bounds = await rail.boundingBox();
      const a = await free.boundingBox(), b = await paid.boundingBox();
      expect(b!.y).toBeGreaterThan(a!.y + a!.height);
      for(const box of [a!, b!]){
        expect(box.x).toBeGreaterThanOrEqual(bounds!.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
      }
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeInViewport();
      await link.focus();
      await expect(link).toBeFocused();
    }
  }
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test('В профиле разделы кабинета предшествуют предложению подписки',async({page,baseURL})=>{
  test.skip(!process.env.E2E_LOCAL_ACCOUNT_PREVIEW||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Только изолированный локальный стенд подписок');
  await login(page,'student');
  await page.goto('/me/account');
  const nav=page.getByRole('main').getByRole('navigation',{name:'Разделы кабинета'});
  const plan=page.getByRole('region',{name:'Персональная подготовка'});
  await expect(plan.getByRole('heading').first()).toBeVisible();
  const link=nav.getByRole('link',{name:'Доступ и чеки'});
  await expect(link).toBeVisible();
  const [links,offer]=await Promise.all([nav.boundingBox(),plan.boundingBox()]);
  expect(links!.y+links!.height).toBeLessThanOrEqual(offer!.y+1);
  await link.click();
  await page.getByRole('link',{name:'Оформить тестовый доступ'}).click();
  const toggle=page.getByRole('checkbox',{name:'Макет письма за три дня до окончания'});
  await expect(toggle).toBeEnabled();
  const row=toggle.locator('..');
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Keyboard and tap update the actual preview setting. No order is submitted.
  const before=await toggle.isChecked();
  const saved=()=>page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/me/preview-period-notices/plus' && r.ok());
  await toggle.focus(); await Promise.all([saved(),toggle.press('Space')]);
  await expect.poll(()=>toggle.isChecked()).toBe(!before);
  await page.reload();await expect.poll(()=>toggle.isChecked()).toBe(!before);
  await Promise.all([saved(),row.click()]);await expect.poll(()=>toggle.isChecked()).toBe(before);
});

test('Реквизиты тестового заказа не перекрывают решение и сохраняют полный номер',async({page,baseURL})=>{
  test.skip(!process.env.E2E_LOCAL_ACCOUNT_PREVIEW||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированный стенд подписок');
  await login(page,'student');
  await page.goto('/account/subscription?product=plus');
  const history=page.getByRole('region',{name:'История заказов'});
  await expect(history.getByRole('link').first().or(history.getByText('Заказов пока нет.',{exact:true})).first()).toBeVisible();
  const pending=history.getByRole('link',{name:/Ожидает подтверждения/}).first();
  const existing=await pending.isVisible();
  if(existing) await pending.click();
  else {
    await page.getByRole('link',{name:'Оформить тестовый доступ'}).click();
    await page.getByRole('button',{name:/^Тестовая покупка/}).click();
  }
  await expect(page).toHaveURL(/\/checkout\/[^/?]+/);
  const id=new URL(page.url()).pathname.split('/').pop()!;
  const confirm=page.getByRole('button',{name:'Подтвердить тестовую покупку'});
  const ref=page.locator('details').filter({has:page.getByText('Номер тестового заказа',{exact:true})});
  await expect(confirm).toBeVisible();
  await expect(ref.locator('code')).toBeHidden();
  const [action,meta]=await Promise.all([confirm.boundingBox(),ref.boundingBox()]);
  expect(action!.y+action!.height).toBeLessThanOrEqual(meta!.y+1);
  await ref.locator('summary').click();await expect(ref.locator('code')).toHaveText(id);
  if(!existing) await page.getByRole('button',{name:'Отменить заказ'}).click();
});

test('Профиль ученика: план и результаты остаются отдельными разделами после возврата', async ({ page, baseURL }) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_LOCAL_ACCOUNT_PREVIEW || !local.test(baseURL ?? '') || !local.test(process.env.E2E_API_URL ?? ''), 'Только изолированный Django');
  const duplicateKeys: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('two children with the same key'))
      duplicateKeys.push(message.text());
  });
  await login(page, 'student');
  await page.goto('/me/account');
  const main = page.getByRole('main');
  const plan = main.getByRole('region', { name: 'Персональная подготовка' });
  const results = main.getByRole('region', { name: 'Результаты тестов' });
  const checkSections = async () => {
    await expect(plan.getByRole('heading').first()).toBeVisible();
    await expect(results.getByRole('heading', { name: 'Результаты тестов' })).toBeVisible();
    await expect(plan).toHaveCount(1);
    await expect(results).toHaveCount(1);
    expect(duplicateKeys).toEqual([]);
  };
  await checkSections();
  await main.getByRole('navigation', { name: 'Разделы кабинета' })
    .getByRole('link', { name: 'История обучения' }).click();
  await expect(page).toHaveURL(/\/me\/history$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/me\/account$/);
  await checkSections();
});

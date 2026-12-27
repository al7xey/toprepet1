import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

test.beforeEach(async({page,baseURL})=>{
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'') || !!process.env.E2E_API_URL,'Только локальная демоверсия');
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===baseURL ? route.continue() : route.abort());
});
test('помощь сначала показывает ответы, находит нужную тему и ведет к поддержке без перехода с экрана',async({page})=>{
  await page.goto('/help');
  const search=page.getByRole('searchbox',{name:'Поиск по вопросам'});
  await expect(search).toBeVisible();
  await search.fill('оплата');
  await expect(page.getByText('Кому платить за урок?',{exact:true})).toBeVisible();
  await page.getByText('Кому платить за урок?',{exact:true}).click();
  await expect(page.getByText(/Согласуйте оплату/)).toBeVisible();
  await search.fill('none-none');
  await expect(page.getByText('Ответ не найден')).toBeVisible();
  await page.getByRole('button',{name:'Все вопросы'}).click();await expect(search).toHaveValue('');
  await page.getByRole('button',{name:'Связаться с поддержкой',exact:true}).click();
  await expect(page.getByRole('link',{name:'Открыть мои уроки'})).toBeInViewport();
  await page.getByRole('tab',{name:'Репетитору',exact:true}).click();
  await expect(page.getByText('Как появляются ученики?',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Открыть мои уроки'})).toHaveAttribute('href','/tutor/lessons');
  await expectNoHorizontalScroll(page);
});
test('оглавление документа удобно для касания и доступно из конца статьи',async({page})=>{
  await page.goto('/legal/payment-refund/');
  const toc=page.getByRole('navigation',{name:'Содержание документа'});
  const refund=toc.getByRole('link',{name:'Возврат денег',exact:true});
  await expect(refund).toBeVisible(); const box=await refund.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);
  await refund.click();await expect(refund).toHaveAttribute('aria-current','location');
  await page.getByRole('button',{name:'К содержанию'}).click();await expect(toc.getByRole('link').first()).toBeFocused();
  await expectNoHorizontalScroll(page);
});
test('очередь анкет видимо предлагает открыть подробности, экран поддержки не обещает работающую оплату',async({page})=>{
  await login(page,'admin');
  await page.goto('/admin/profiles');const row=page.getByRole('button',{name:/Открыть анкету:/}).first();
  await expect(row.locator('.ap-row-arrow')).toBeVisible();await row.click();await expect(page.getByRole('dialog')).toBeVisible();await expectNoHorizontalScroll(page);await page.keyboard.press('Escape');
  await page.goto('/admin/chat-reports');await expect(page.getByLabel('Номер обращения')).toHaveAttribute('placeholder','Из сообщения о жалобе');
  await page.goto('/admin/subscriptions');await expect(page.getByText('Поддержка доступна на сервере')).toBeVisible();await expectNoHorizontalScroll(page);
});

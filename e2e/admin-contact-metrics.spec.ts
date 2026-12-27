import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

test.beforeEach(async({page,baseURL})=>{
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'') || !!process.env.E2E_API_URL,'Только локальная демоверсия');
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===baseURL ? route.continue() : route.abort());
});
test('переход к поддержке переводит фокус и следующий Tab начинает нужный маршрут',async({page})=>{
  await page.goto('/help/');
  await page.getByRole('searchbox',{name:'Поиск по вопросам'}).fill('оплата');
  await page.getByRole('button',{name:'Связаться с поддержкой',exact:true}).click();
  await expect(page.getByRole('region',{name:'Связаться с поддержкой'})).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link',{name:'Открыть мои уроки'})).toBeFocused();
  await expectNoHorizontalScroll(page);
});
test('обновление метрик видно в одной строке с заголовком без лишнего ряда',async({page})=>{
  await login(page,'admin');
  await page.goto('/admin/metrics');
  await expect(page.getByText('Люди',{exact:true})).toBeVisible();
  const title=page.getByRole('heading',{name:'Метрики'}), refresh=page.getByRole('button',{name:'Обновить метрики'});
  const titleBox=await title.boundingBox(), refreshBox=await refresh.boundingBox();
  expect(titleBox).not.toBeNull();expect(refreshBox).not.toBeNull();
  expect(Math.abs(titleBox!.y+titleBox!.height/2-refreshBox!.y-refreshBox!.height/2)).toBeLessThan(5);
  await refresh.click();
  await expect(page.getByText('Люди',{exact:true})).toBeVisible();
  await expectNoHorizontalScroll(page);
});

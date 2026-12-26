import { expect,test } from '@playwright/test';

test('гостевой помощник: из главной в чат с различимыми авторами и сохраняемой сложной темой',async({page,baseURL})=>{
  test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное демо');
  await page.goto('/');
  await page.getByRole('navigation',{name:'Помощь с учёбой'}).getByRole('link',{name:/Спросить ИИ/}).click();
  await page.getByRole('button',{name:'Как найти процент от числа?'}).click();
  await page.getByRole('button',{name:'Отправить сообщение',exact:true}).click();
  await expect(page.locator('.guest-message.assistant')).toContainText('Процент');
  const outgoing=page.locator('.guest-message.user');
  await expect(outgoing).toHaveCSS('color','rgb(255, 255, 255)');
  await page.getByText('Сложные темы',{exact:true}).click();
  await page.getByLabel('Название темы').fill('Проценты');
  await page.getByRole('button',{name:'Сохранить тему'}).click();
  await expect(page.getByText('Тема сохранена.')).toBeVisible();
});
test('на телефоне кнопки навигации теста стоят рядом, а вопрос остаётся доступен',async({page,viewport})=>{
  test.skip((viewport?.width??1440)>760,'Мобильная компоновка');
  await page.goto('/learn/math/percent/');
  await expect(page.getByText('Вопрос 1 из 10')).toBeVisible();
  const back=await page.getByRole('button',{name:'Назад',exact:true}).boundingBox();
  const forward=await page.getByRole('button',{name:'Пропустить',exact:true}).boundingBox();
  expect(back).not.toBeNull();expect(forward).not.toBeNull();
  expect(Math.abs(back!.y-forward!.y)).toBeLessThan(2);
  expect(back!.x+back!.width).toBeLessThan(forward!.x);
  await page.getByRole('button',{name:'Пропустить',exact:true}).click();
  await expect(page.getByText('Вопрос 2 из 10')).toBeVisible();
});

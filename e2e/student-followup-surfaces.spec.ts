import { expect,test } from '@playwright/test';
import { login,expectNoHorizontalScroll } from './helpers';

test('Фото профиля: название и редактирование остаются на одной удобной строке', async({page})=>{
  await login(page,'student');
  await page.goto('/me/account/settings?section=data');
  const row=page.locator('.trk-account-photo-row');
  const heading=row.getByRole('heading',{name:'Фото профиля'});
  await expect(heading).toBeVisible();
  await expect(row.getByText('Сохраняется сразу после выбора')).toBeVisible();
  const edit=row.getByLabel('Изменить фото');
  expect(await edit.evaluate(e=>e.closest('form')===null)).toBe(true);
  const title=await heading.boundingBox(),box=await row.boundingBox();
  expect(title!.width).toBeGreaterThanOrEqual(104);
  expect(box!.height).toBeLessThan(140);
  await expectNoHorizontalScroll(page);
});

test('Мобильное меню сообщения можно закрыть видимой кнопкой и снова открыть',async({page})=>{
  test.skip((page.viewportSize()?.width??1440)>760,'Компактное меню');
  await login(page,'student');
  await page.goto('/me/chats/c-1');
  const action=page.getByRole('log').locator('.tg-msg.out').first().getByRole('button',{name:'Действия с сообщением'});
  await action.tap();
  const menu=page.getByRole('menu',{name:'Действия с сообщением'});
  await expect(menu.getByRole('menuitem')).toHaveText(['Ответить','Копировать','Удалить']);
  const close=page.getByRole('button',{name:'Закрыть действия с сообщением'});
  await expect(close).toBeVisible();
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await close.tap();
  await expect(menu).toBeHidden();
  await expect(action).toBeVisible();
  await action.tap();
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem',{name:'Ответить'}).tap();
  await expect(page.getByRole('textbox',{name:'Сообщение',exact:true})).toBeVisible();
  await expect(page.getByRole('menu')).toBeHidden();
  await expectNoHorizontalScroll(page);
});

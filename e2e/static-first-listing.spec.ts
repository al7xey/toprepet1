import {randomBytes,randomUUID} from 'node:crypto';
import {expect,test} from '@playwright/test';

test('Свежая статическая анкета сохраняет изменения, но не публикуется без модератора',async({page,baseURL})=>{
  test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Только локальная статическая сборка');
  const name='Преподаватель '+randomUUID().slice(0,8),password=randomBytes(32).toString('base64url');
  await page.goto('/signup?role=tutor');
  await page.getByLabel('Имя',{exact:true}).fill(name);await page.getByLabel('Почта',{exact:true}).fill(randomUUID()+'@example.invalid');
  await page.getByLabel('Пароль',{exact:true}).fill(password);await page.getByLabel('Повторите пароль',{exact:true}).fill(password);
  await page.getByText('Принимаю правила регистрации').click();await page.getByRole('button',{name:'Создать аккаунт'}).click();
  await expect(page).not.toHaveURL(/\/signup/);
  await page.goto('/tutor/profile/edit?step=3');
  const price=page.getByLabel('Цена за 60 минут, ₽',{exact:true});
  await price.fill('925');
  await page.getByLabel('Формат занятий',{exact:true}).selectOption('online');
  await page.getByRole('button',{name:'Дальше'}).click();
  await expect(page).toHaveURL(/step=4/);await page.getByRole('button',{name:'Дальше'}).click();
  await expect(page).toHaveURL(/step=5/);await expect(page.getByText(/Для отправки на проверку нужен локальный сервер/)).toBeVisible();
  await expect(page.getByRole('button',{name:/Опубликовать анкету|Отправить на проверку/})).toHaveCount(0);
  await page.getByRole('link',{name:'К моей анкете'}).click();await expect(page).toHaveURL(/\/tutor\/profile\/?$/);
  await page.goto('/tutor/profile/edit?step=3');await page.reload();await expect(price).toHaveValue('925');
  await page.goto('/teachers/?query='+encodeURIComponent(name));
  await expect(page.locator('a[data-tutor-id]').filter({hasText:name})).toHaveCount(0);
});

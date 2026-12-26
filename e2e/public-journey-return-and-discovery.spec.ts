import { expect,test } from '@playwright/test';
import {login} from './helpers';

test('Поиск сохраняет направление до подключения обработчиков; гость может читать помощь для репетиторов',async({page})=>{
  await page.goto('/');
  const search=page.locator('form.sky-search');
  await expect(search).toHaveAttribute('method','get');
  await expect(search).toHaveAttribute('action',/\/teachers\/$/);
  await page.goto('/help');
  await page.getByRole('tab',{name:'Репетитору'}).click();
  await expect(page.getByText('Как появляются ученики?',{exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'Ученику'}).click();
  await expect(page.getByText('Как записаться на занятие?',{exact:true})).toBeVisible();
});

test('Исправление совпадающих паролей убирает устаревшую ошибку; подсказка имени указывает, что изменить',async({page})=>{
  await page.goto('/signup');
  const name=page.locator('input[name=name]'),pw=page.locator('[name=password]'),repeat=page.locator('[name=repeat]');
  await name.fill('Я'); await pw.fill('Alpha-demo!'); await repeat.fill('Bravo-demo!');
  await page.getByRole('button',{name:'Создать аккаунт'}).click();
  await expect(name).toHaveAccessibleDescription('В имени нужно хотя бы два символа');
  await expect(repeat).toHaveAccessibleDescription('Пароли не совпадают');
  await pw.fill('Bravo-demo!');
  await expect(repeat).not.toHaveAttribute('aria-invalid','true');
  await repeat.fill(''); await page.getByRole('button',{name:'Создать аккаунт'}).click();
  await expect(repeat).toHaveAccessibleDescription('Повторите пароль');
  await name.fill('Я'.repeat(121)); await page.getByRole('button',{name:'Создать аккаунт'}).click();
  await expect(name).toHaveAccessibleDescription('Имя должно быть не длиннее 120 символов');
});

test('Репетитора не приглашают повторно создать анкету, стоимость откликов ясна до открытия заявок',async({page})=>{
  await login(page,'tutor');
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.getByRole('link',{name:'Стать репетитором',exact:true})).toHaveCount(0);
  await page.goto('/for-repetitor');
  await expect(page.getByText('Отправлять отклики со своей ценой можно с Pro.',{exact:false})).toBeVisible();
});

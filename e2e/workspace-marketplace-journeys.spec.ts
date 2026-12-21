import { expect, test } from '@playwright/test';
import { login } from './helpers';

test.skip(Boolean(process.env.E2E_API_URL), 'Изолированные данные локального демо');

test('После обновления остаётся выбранный предмет ленты, включая пустую выборку', async ({page}) => {
  await login(page,'student');
  await page.goto('/requests');
  const filter = page.getByRole('combobox',{name:'Предмет'});
  await filter.selectOption('Физика');
  await page.reload();
  await filter.waitFor();
  await expect(filter).toHaveValue('Физика');
  await expect(page.getByText('Заявок по этому предмету нет')).toBeVisible();
  await page.getByRole('button',{name:'Сбросить фильтр'}).click();
  await expect(filter).toHaveValue('');
  await expect(page).not.toHaveURL(/subject=/);
});

test('Отправленное предложение: точная цена и статус сохраняются отдельно от состояния заявки', async ({page}) => {
  await login(page,'tutor');
  await page.evaluate(() => {
    const key='toprepet-mock-v5';
    const state=JSON.parse(localStorage.getItem(key)!);
    state.responses.push({...state.responses[0],id:'ws-local-offer',requestId:'r-2',tutorId:'ekaterina-morozova',status:'declined',price:1350,message:'Начнём с устной практики.'});
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/tutor/requests');
  const mine=page.getByRole('tab',{name:/Мои отклики/});
  await mine.click();
  await page.reload();
  await mine.waitFor();
  await expect(mine).toHaveAttribute('aria-selected','true');
  const offer=page.getByRole('article').filter({hasText:'Отклик отклонён'});
  await offer.getByText('Ваше предложение',{exact:true}).click();
  await expect(offer).toContainText('Начнём с устной практики.');
  await expect(offer).toContainText(/1\s350\s₽ за урок/);
  await expect(offer.getByRole('list',{name:'Предложенное время (МСК)'})).toBeVisible();
});

test('Завершённая заявка ведёт к следующему шагу, не создавая новую запись', async ({page}) => {
  await login(page,'student');
  await page.evaluate(() => {
    const key='toprepet-mock-v5';
    const state=JSON.parse(localStorage.getItem(key)!);
    for(const status of ['booked','expired']) state.requests.push({...state.requests[0],id:'ws-'+status,status});
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/me/requests/ws-booked');
  await page.locator('.trk-note').getByRole('link',{name:'Мои уроки'}).click();
  await expect(page).toHaveURL(/\/me\/lessons\/?$/);
  await page.goto('/me/requests/ws-expired');
  await page.locator('.trk-note').getByRole('link',{name:'Создать заявку'}).click();
  await expect(page).toHaveURL(/\/me\/requests\/new\/?$/);
  await expect(page.getByRole('button',{name:'Дальше',exact:true})).toBeVisible();
});

test('Архив уроков показывает уроки до переключателя текущей доступности', async ({page}) => {
  await login(page,'tutor');
  await page.goto('/tutor/lessons');
  await page.getByRole('tab',{name:'Прошедшие'}).click();
  const first=page.locator('.ll-fit article').first();
  const ready=page.getByRole('heading',{name:'Готов помочь сейчас'});
  await expect(first).toBeVisible(); await expect(ready).toBeVisible();
  expect((await first.boundingBox())!.y).toBeLessThan((await ready.boundingBox())!.y);
});

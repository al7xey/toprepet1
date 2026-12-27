import {expect, test} from '@playwright/test';

test('Цена вне текущего предложения допустима; неверный диапазон не двигает панель', async ({page}) => {
  await page.goto('/teachers/');
  await page.getByRole('button',{name:'Цена',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Цена',exact:true});
  const from=dialog.getByLabel('От, ₽',{exact:true}), to=dialog.getByLabel('До, ₽',{exact:true});
  await expect(to).toHaveValue('2200');
  const top=(await dialog.boundingBox())!.y;
  await from.fill('2000');await to.fill('1000');
  await expect(dialog.getByRole('button',{name:'Применить'})).toBeDisabled();
  await expect(dialog.getByRole('slider').first()).toBeDisabled();
  await expect.poll(async()=>Math.abs((await dialog.boundingBox())!.y-top)).toBeLessThan(2);
  await dialog.getByRole('button',{name:'Очистить цену'}).click();
  await to.fill('400');
  await expect(to).not.toHaveAttribute('aria-invalid','true');
  await expect(dialog.getByText('Пока нет анкет с такой ценой.',{exact:false})).toBeVisible();
  await dialog.getByRole('button',{name:'Применить'}).click();
  await expect(page).toHaveURL(/[?&]priceMax=400/);
});

test('Полный список предметов сохраняет число отмеченных и снимает выбор сразу',async({page})=>{
  await page.goto('/teachers/');
  await page.getByRole('button',{name:'Предмет',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Предмет',exact:true});
  await dialog.getByRole('button',{name:'Все предметы'}).click();
  await dialog.getByRole('checkbox',{name:'Математика',exact:true}).check();
  await dialog.getByRole('checkbox',{name:'Английский язык',exact:true}).check();
  await expect(dialog.getByLabel('Выбрано предметов')).toHaveText('2');
  await dialog.getByRole('button',{name:'Снять выбор'}).click();
  await expect(dialog.getByLabel('Выбрано предметов')).toHaveText('0');
  await expect(dialog.getByRole('checkbox',{name:'Математика',exact:true})).not.toBeChecked();
  await expect(dialog.getByRole('button',{name:'Снять выбор'})).toBeDisabled();
});

test('Поиск и очистка на главной сохраняют управление; неизвестный профиль дает отдельный выход',async({page})=>{
  await page.goto('/');
  const search=page.getByRole('searchbox');
  await search.fill('Информатика');
  const clear=page.getByRole('button',{name:'Очистить поиск',exact:true});
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(clear).not.toBeVisible();
  await search.fill('Информатика');
  await page.getByRole('button',{name:'Найти репетитора'}).click();
  await expect(page).toHaveURL(/teachers.*query=/);
  await page.goto('/teachers/no-such-tutor/');
  await expect(page.getByRole('heading',{name:'Анкета не найдена'})).toBeVisible();
  await expect(page.getByRole('link',{name:'К репетиторам'})).toBeVisible();
});

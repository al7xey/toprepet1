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
  await dialog.getByRole('button',{name:'Закрыть фильтры'}).click();
  await page.getByRole('button',{name:'Цена',exact:true}).click();
  await to.fill('400');
  await expect(to).not.toHaveAttribute('aria-invalid','true');
  await expect(dialog.getByText('Пока нет анкет с такой ценой.',{exact:false})).toBeVisible();
  await dialog.getByRole('button',{name:'Применить'}).click();
  await expect(page).toHaveURL(/[?&]priceMax=400/);
});

test('Полный список предметов сохраняет число отмеченных и сбрасывает через крестик',async({page})=>{
  await page.goto('/teachers/');
  await page.getByRole('button',{name:'Предмет',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Предмет',exact:true});
  await dialog.getByRole('button',{name:'Все предметы'}).click();
  await dialog.getByRole('checkbox',{name:'Математика',exact:true}).check();
  await dialog.getByRole('checkbox',{name:'Английский язык',exact:true}).check();
  await expect(dialog.getByLabel('Выбрано предметов')).toHaveText('2');
  await expect(dialog.getByRole('button',{name:'Снять выбор'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Применить'}).click();
  await dialog.getByRole('button',{name:'Применить'}).click();
  await expect(page.getByRole('button',{name:'Убрать фильтр: Математика'})).toBeVisible();
  await page.getByRole('button',{name:'Предмет',exact:true}).click();
  await dialog.getByRole('button',{name:'Все предметы'}).click();
  await expect(dialog.getByLabel('Выбрано предметов')).toHaveText('2');
  await dialog.getByRole('button',{name:'Закрыть фильтры'}).click();
  await expect(page.getByRole('button',{name:'Убрать фильтр: Математика'})).toHaveCount(0);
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

test('Модалка: единственное действие, X сбрасывает свой раздел, Escape и фон отменяют только черновик',async({page})=>{
  await page.goto('/teachers/?query=Екатерина&subject=Математика&priceMax=1800&sort=price_desc');
  const priceTrigger=page.getByRole('button',{name:'Цена',exact:true});
  await priceTrigger.click();
  const price=page.getByRole('dialog',{name:'Цена',exact:true});
  await expect(price.locator('.trh-fpage-foot button')).toHaveCount(1);
  await expect(price.getByRole('button',{name:'Сбросить',exact:true})).toHaveCount(0);
  await price.getByLabel('До, ₽').fill('1600');
  await page.keyboard.press('Escape');
  await expect(price).toHaveCount(0);await expect(page).toHaveURL(/priceMax=1800/);
  await priceTrigger.click();await price.getByLabel('До, ₽').fill('1500');
  await page.mouse.click(4,4);
  await expect(price).toHaveCount(0);await expect(page).toHaveURL(/priceMax=1800/);
  await priceTrigger.click();await price.getByRole('button',{name:'Закрыть фильтры'}).click();
  await expect(page).not.toHaveURL(/priceMax=/);await expect(page).toHaveURL(/subject=/);
  await expect(page).toHaveURL(/sort=price_desc/);
  await page.getByRole('button',{name:'Фильтры',exact:true}).click();
  const full=page.getByRole('dialog',{name:'Фильтры',exact:true});
  await expect(full.locator('.trh-fpage-foot button')).toHaveCount(1);
  await full.getByRole('button',{name:'Закрыть фильтры'}).click();
  await expect(page).not.toHaveURL(/subject=/);
  await expect(page.getByRole('searchbox')).toHaveValue('Екатерина');
});

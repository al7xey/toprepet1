import { expect, test } from '@playwright/test';

test('Пустой каталог передает текущую тему в черновик заявки', async ({page}) => {
  await page.goto('/teachers/?query=Астрономия');
  await expect(page.getByText('Репетиторы не найдены', {exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Создать заявку',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'Описание задачи'})).toHaveValue('Астрономия');
});

test('Гостевая помощь меняет маршрут уроков и сохраняет роль при обновлении', async ({page}) => {
  await page.goto('/help/');
  await page.getByRole('tab',{name:'Репетитору'}).click();
  await expect(page.getByRole('link',{name:'Открыть мои уроки'})).toHaveAttribute('href',/\/tutor\/lessons\/?$/);
  await page.reload();
  await expect(page.getByRole('tab',{name:'Репетитору'})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Ученику'}).click();
  await expect(page.getByRole('link',{name:'Открыть мои уроки'})).toHaveAttribute('href',/\/me\/lessons\/?$/);
});

test('Выбранная роль регистрации не меняется после перехода ко входу и обратно', async ({page}) => {
  await page.goto('/signup?role=tutor');
  await page.locator('.trk-auth-foot').getByRole('link',{name:'Войти'}).click();
  await page.getByRole('link',{name:'Зарегистрироваться'}).click();
  await expect(page.getByRole('tab',{name:'Хочу преподавать'})).toHaveAttribute('aria-selected','true');
});

test('Сравнение с главной не начинает покупку и ведет к нужной роли', async ({page}) => {
  await page.goto('/');
  const plans=page.locator('.home-plan-peek');
  await plans.getByRole('button',{name:'Репетитору'}).click();
  await expect(plans).toContainText('499');
  await plans.getByRole('link',{name:/Сравнить тарифы/}).click();
  await expect(page).toHaveURL(/\/pricing\/?(?:\?[^#]*)?#pricing-tutor$/);
});

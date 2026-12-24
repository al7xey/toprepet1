import { expect,test } from '@playwright/test';

test('название одноэкранной заявки остаётся по центру при проверке и возврате',async({page})=>{
  await page.goto('/');
  const enter=page.getByRole('navigation',{name:'Помощь с учёбой'}).getByRole('link',{name:/Создать заявку/});
  await enter.click();
  const wizard=page.locator('.p-request-wizard');
  const button=(name:string)=>wizard.getByRole('button',{name,exact:true});
  const measure=async()=>{
    await expect(wizard.getByRole('heading',{name:'Создать заявку',level:1})).toBeVisible();
    const g=await wizard.evaluate(el=>{
      const row=el.querySelector('.trk-pagehead-row')!.getBoundingClientRect();
      const title=el.querySelector('h1')!;const range=document.createRange();range.selectNodeContents(title);
      const text=range.getBoundingClientRect();
      return {centered:Math.abs((text.left+text.right-row.left-row.right)/2),overflow:document.documentElement.scrollWidth-innerWidth};
    });
    expect(g.centered).toBeLessThan(2);expect(g.overflow).toBeLessThanOrEqual(1);
    await expect(wizard.getByRole('group',{name:'Данные заявки'})).toBeVisible();
    await expect(wizard.getByRole('list',{name:'Шаги заявки'})).toHaveCount(0);
  };
  await measure();
  await button('Войти').click();
  await expect(page.getByText('Выберите хотя бы один предмет',{exact:true})).toBeVisible();
  await measure();
  for(const name of ['Математика','5–9 класс','Домашние задания','Выходные'])await button(name).click();
  await wizard.getByLabel('Описание задачи').fill('Нужны упражнения.');
  await button('Войти').click();await expect(page).toHaveURL(/\/login/);
  await page.goBack();await measure();
  for(const name of ['Математика','5–9 класс','Домашние задания','Выходные'])await expect(button(name)).toHaveAttribute('aria-pressed','true');
  await expect(wizard.getByLabel('Описание задачи')).toHaveValue('Нужны упражнения.');
});

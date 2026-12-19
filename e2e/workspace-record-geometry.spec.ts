import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('Метрики: определение у каждого числа, последняя группа использует всю ширину', async ({page}) => {
  await login(page,'admin');
  await page.goto('/admin/metrics');
  const section=page.getByRole('region',{name:'Заявки и помощник'});
  const metrics=section.locator('dl');
  await expect(metrics.locator('dt')).toHaveCount(3);
  await expect(metrics.locator('dd')).toHaveCount(3);
  const a=await metrics.locator(':scope > div').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
  if ((page.viewportSize()?.width ?? 0) > 960) {
    expect(a[2].top).toEqual(a[0].top);
    const emptyRight=await metrics.evaluate(el=>el.getBoundingClientRect().right-el.lastElementChild!.getBoundingClientRect().right);
    expect(emptyRight).toBeLessThan(30);
  } else expect(a[2].top).toBeGreaterThan(a[0].top);
  await expectNoHorizontalScroll(page);
});

test('Материалы: название и предмет на одной линии только при достаточной ширине', async ({page}) => {
  await login(page,'tutor');
  await page.goto('/tutor/materials');
  const title=page.getByRole('textbox',{name:'Название'}), subject=page.getByRole('textbox',{name:'Предмет'});
  await expect(title).toBeVisible();
  const a=await title.boundingBox(),b=await subject.boundingBox(),text=await page.getByRole('textbox',{name:'Текст материала'}).boundingBox();
  expect(a&&b&&text).toBeTruthy();
  if ((page.viewportSize()?.width ?? 0)>960) {
    expect(Math.abs(a!.y-b!.y)).toBeLessThan(2); expect(text!.width).toBeGreaterThan(a!.width);
  } else expect(b!.y).toBeGreaterThan(a!.y+a!.height);
  await expectNoHorizontalScroll(page);
});

test('Проверка документов: действие рядом с заголовком и названный документ', async ({page}) => {
  await login(page,'admin'); await page.goto('/admin/documents');
  const title=page.getByRole('heading',{name:'Проверка документов'});
  await expect(title.locator('xpath=ancestor::header').getByRole('button',{name:'Обновить очередь'})).toBeVisible();
  await expect(page.getByRole('heading',{level:2}).first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('Недоступная запись урока не убирает заголовок и возврат из кабинета', async ({page})=>{
  await login(page,'student');await page.goto('/me/lessons/absent-layout-check');
  await expect(page.getByRole('heading',{name:'Урок',exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('main header').getByRole('link',{name:'Уроки'})).toHaveAttribute('href','/me/lessons');
});

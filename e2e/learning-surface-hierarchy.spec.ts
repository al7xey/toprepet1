import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

async function edge(control: Locator) {
  return control.evaluate(el => {
    const css = getComputedStyle(el);
    return css.borderTopStyle === 'solid' && css.boxShadow === 'none';
  });
}

test('Гостевой помощник: истории и примеру видны границы, выбор примера не отправляет сообщение', async ({page}) => {
  await page.goto('/assistant/');
  const history = page.getByRole('button',{name:'История',exact:true});
  const example = page.getByRole('button',{name:'Как найти процент от числа?'});
  const input = page.getByRole('textbox',{name:'Сообщение помощнику'});
  await expect(history).toBeVisible();
  expect(await edge(history)).toBe(true);
  expect(await edge(example)).toBe(true);
  await example.click();
  await expect(input).toHaveValue('Как найти процент от числа?');
  await expect(page.locator('.guest-message')).toHaveCount(0);
  await history.click();
  await page.getByRole('button',{name:'К чату'}).click();
  await expect(input).toHaveValue('Как найти процент от числа?');
  const topics=page.locator('.as-topics');
  expect(await edge(topics)).toBe(true);
  await topics.locator('summary').click();
  await expect(topics).toHaveAttribute('open','');
  await expectNoHorizontalScroll(page);
});

test('В демонстрационном диалоге вопрос и ответ различаются не только положением',async({page,baseURL})=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Изолированное демо');
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin?route.continue():route.abort());
  await page.goto('/assistant/');
  await page.getByRole('button',{name:'Как найти процент от числа?'}).click();
  await page.locator('.guest-compose button[type=submit]').click();
  const question=page.locator('.guest-message.user'),answer=page.locator('.guest-message.assistant');
  await expect(answer).toBeVisible();
  const authorColor=await question.evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(authorColor).not.toBe(await answer.evaluate(el=>getComputedStyle(el).backgroundColor));
  await expect(question).not.toBeEmpty();
  await expectNoHorizontalScroll(page);
});

test('Длинная сохраненная тема не обрезается углами на узком экране',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  await page.goto('/assistant/');
  await page.locator('.as-topics summary').click();
  const title='Графики функций: как определить область значений и точки пересечения прямой с параболой на рисунке';
  await page.getByRole('textbox',{name:'Название темы'}).fill(title);
  await page.getByRole('button',{name:'Сохранить сложную тему'}).click();
  const saved=page.getByRole('button',{name:title,exact:true});
  await expect(saved).toBeVisible();
  expect(await saved.evaluate(el=>parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeLessThanOrEqual(22);
  await saved.click();
  await expect(page.getByRole('textbox',{name:'Сообщение помощнику'})).toHaveValue(title);
  await expectNoHorizontalScroll(page);
});

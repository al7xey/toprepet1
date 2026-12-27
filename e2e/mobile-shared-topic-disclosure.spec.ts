import { test, expect } from '@playwright/test';

test('guest assistant uses the shared topic disclosure and field after direct navigation', async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  await page.goto('/assistant/');
  const panel=page.locator('.p-guest-chat');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveCSS('background-image','none');
  await expect(panel).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(panel).toHaveCSS('backdrop-filter','none');
  const disclosure=page.locator('.as-topics');
  const summary=disclosure.locator('summary');
  await expect(summary).toHaveCSS('list-style-type','none');
  await expect(summary.locator('svg')).toHaveCount(1);
  await summary.click();
  const field=disclosure.getByRole('textbox',{name:'Название темы'});
  await field.fill('Формула Виета');
  await disclosure.getByRole('button',{name:'Сохранить тему'}).click();
  await expect(disclosure.getByRole('button',{name:'Формула Виета',exact:true})).toBeVisible();
  await disclosure.getByRole('button',{name:'Формула Виета',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'Сообщение помощнику'})).toHaveValue('Формула Виета');
  await disclosure.getByRole('button',{name:'Удалить тему: Формула Виета'}).click();
  await expect(disclosure.getByRole('button',{name:'Формула Виета',exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('expanded guest topics stay below the composer in the document flow', async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  await page.goto('/assistant/');
  const topics=page.locator('.as-topics');
  await topics.locator('summary').click();
  const geometry=()=>topics.evaluate(el=>{
    const helper=el.querySelector('.as-topic-hint')!;
    const composer=document.querySelector('.guest-compose')!;
    return {
      innerScroll:el.scrollHeight-el.clientHeight,
      separates:composer.getBoundingClientRect().bottom<=el.getBoundingClientRect().top+1,
      fits:helper.getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom+1
    };
  });
  const clean={innerScroll:0,separates:true,fits:true};
  expect(await geometry()).toEqual(clean);
  const title='Длинная тема с подробным названием, которое переносится на несколько строк на узком экране';
  await topics.getByLabel('Название темы').fill(title);
  await topics.getByRole('button',{name:'Сохранить тему'}).click();
  const saved=topics.getByRole('button',{name:title,exact:true});
  await expect(saved).toBeVisible();
  expect(await geometry()).toEqual(clean);
  await saved.click();
  const composer=page.getByRole('textbox',{name:'Сообщение помощнику'});
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue(title);
  await expect(page.locator('.guest-message')).toHaveCount(0);
});

test('guest assistant preserves an unsent question when choosing a saved topic or example, and recovers topic loading', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('toprepet-guest-topic-labels-v1','invalid json'));
  await page.goto('/assistant/');
  const box=page.getByRole('textbox',{name:'Сообщение помощнику'});
  await box.fill('Помоги разобраться с задачей');
  await page.getByRole('button',{name:'Как найти процент от числа?'}).click();
  await expect(box).toHaveValue('Помоги разобраться с задачей\nКак найти процент от числа?');
  const topics=page.locator('.as-topics'), summary=topics.locator('summary');
  await summary.click();
  await expect(topics.getByRole('alert')).toContainText('Список тем недоступен');
  await summary.click();
  await page.evaluate(()=>localStorage.setItem('toprepet-guest-topic-labels-v1',JSON.stringify([{id:'synthetic-topic',title:'Формула Виета'}])));
  await summary.click();
  const saved=topics.getByRole('button',{name:'Формула Виета',exact:true});
  await expect(saved).toBeVisible();
  await expect(topics.getByRole('alert')).toHaveCount(0);
  await saved.click();
  await expect(box).toHaveValue('Помоги разобраться с задачей\nКак найти процент от числа?\nФормула Виета');
  await expect(box).toBeFocused();
  await expect(page.locator('.guest-message')).toHaveCount(0);
});

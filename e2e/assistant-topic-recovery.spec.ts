import { expect, test } from '@playwright/test';
import { login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;

test('saved topic recovery preserves the current draft and keyboard inset', async ({page, baseURL}) => {
  test.skip(!loopback.test(api ?? '') || !loopback.test(baseURL ?? '') || !process.env.E2E_JOURNEY_TEST_DIR, 'Только изолированный локальный Django с синтетическими учетными записями');
  // Simulate transient read failure only; the topic and conversation stay local.
  await login(page,'student');
  await page.goto('/me/chats/assistant');
  const box=page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'});
  await expect(box).toBeVisible();
  await box.fill('Помоги с моей задачей');
  let reads=0;
  await page.route(api+'/assistant/study-topics',route=>{
    if(route.request().method()!=='GET')return route.continue();
    if(++reads===1)return route.fulfill({status:503,json:{message:'Временная ошибка'}});
    return route.fulfill({status:200,json:[{id:'synthetic-topic',title:'Теорема Виета'}]});
  });
  const panel=page.locator('.as-topics'), summary=panel.locator('summary');
  await summary.click();
  await expect(panel.getByRole('alert')).toContainText('Список тем недоступен');
  await summary.click();
  await summary.click();
  const topic=panel.getByRole('button',{name:'Теорема Виета',exact:true});
  await expect(topic).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await topic.click();
  await expect(box).toHaveValue('Помоги с моей задачей\nТеорема Виета');
  await expect(box).toBeFocused();
  if ((page.viewportSize()?.width??1440) < 761) {
    const field=panel.getByLabel('Название темы');
    await field.focus();
    await field.fill('Новая тема');
    await expect(field).toBeFocused();
    await page.evaluate(()=>{
      const vp=window.visualViewport!;
      Object.defineProperty(vp,'height',{configurable:true,get:()=>340});
      Object.defineProperty(vp,'scale',{configurable:true,get:()=>1});
      Object.defineProperty(vp,'offsetTop',{configurable:true,get:()=>0});
      vp.dispatchEvent(new Event('resize'));
    });
    const main=page.locator('.tg-main');
    await expect(main).toHaveClass(/as-keyboard-open/);
    await field.scrollIntoViewIfNeeded();
    await expect.poll(async()=>{const r=await field.boundingBox();return r&&r.y>=0&&r.y+r.height<=341;}).toBeTruthy();
    await summary.focus();
    await expect(main).not.toHaveClass(/as-keyboard-open/);
  }
  await expect(page.locator('.as-thread .tg-text')).not.toContainText('Помоги с моей задачей');
});

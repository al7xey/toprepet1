import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('История ИИ: поиск, смена разговора, новый и датированные строки', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Создаём только изолированную историю в демо.');
  await login(page, 'student','demo',60000);
  await page.goto('/me/chats/assistant');
  const wide = page.viewportSize()!.width >= 1100;
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  const trigger = page.getByRole('button', { name: 'История разговоров с ИИ-помощником' });
  const buttons = page.locator('.as-history-list .as-history-select');
  const panel = page.getByRole('complementary', { name: 'История ИИ-помощника' });
  const chat = page.locator('.as-conversation');
  const heading = page.getByRole('heading', { name: 'ИИ-помощник', exact: true });
  const question = 'Как разложить квадратный трёхчлен?';
  const recent = 'Как найти скорость по графику?';
  const makeQuestion = async (value: string) => {
    await field.fill(value);
    await field.press('Enter');
    await expect(page.locator('.as-thread .tg-text')).toHaveCount(3);
  };
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1,{timeout:45000});
  await expect(page.getByRole('button',{name:'Начать новый разговор'})).toHaveCount(0);
  await expect(page.getByText('Фото недоступны.',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Прикрепить фото задания'})).toHaveCount(0);
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/assistant-empty-after-'+test.info().project.name+'.png'});
  await makeQuestion(question);
  await page.getByRole('button', { name: 'Начать новый разговор' }).click();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1,{timeout:45000});
  await makeQuestion(recent);
  await trigger.click();
  await expect(panel).toBeVisible();
  const back = panel.getByRole('button', { name: 'Закрыть историю' });
  const title = panel.getByRole('heading', { name: 'История ИИ-помощника' });
  const [backBox, titleBox] = await Promise.all([back.boundingBox(), title.boundingBox()]);
  expect(backBox!.x + backBox!.width).toBeLessThanOrEqual(titleBox!.x);
  if (wide) {
    await expect(chat).toBeVisible();
    await expect(field).toBeVisible();
    const [transcript, history, composer] = await Promise.all([
      chat.boundingBox(), panel.boundingBox(), field.boundingBox(),
    ]);
    expect(transcript!.x + transcript!.width).toBeLessThanOrEqual(history!.x);
    expect(composer!.x + composer!.width).toBeLessThanOrEqual(history!.x);
    await expect(field).toBeInViewport({ ratio: 1 });
  } else {
    await expect(chat).toBeHidden();
    await expect(field).toBeHidden();
  }
  await expect(panel.locator('time')).toHaveCount(2);
  await expect(panel.locator('.as-history-list li[aria-current=true]')).toContainText(recent);
  const search = panel.getByRole('searchbox', { name: 'Поиск по истории' });
  await search.fill('ТРЕХЧЛЕН');
  await expect(buttons).toHaveCount(1);
  const old = panel.getByRole('button', { name: question, exact: true });
  await expect(old).toBeVisible();
  await search.fill('совпадений нет');
  await expect(panel.getByText('Ничего не найдено.')).toBeVisible();
  await panel.getByRole('button', { name: 'Сбросить поиск' }).click();
  await expect(search).toBeFocused();
  await expect(buttons).toHaveCount(2);
  await old.click();
  await expect(page.locator('.as-thread .tg-text').nth(1)).toHaveText(question);
  if (wide) await expect(panel).toBeVisible();
  else {
    await expect(panel).toHaveCount(0);
    await expect(heading).toBeFocused();
    await trigger.click();
  }
  await expect(panel.locator('.as-history-list li[aria-current=true]')).toContainText(question);
  const create = panel.getByRole('button', { name: 'Новый разговор', exact: true });
  await expect(create).toHaveCount(1);
  if (page.viewportSize()!.width <= 760) {
    await expect(create).toHaveText('', { useInnerText: true });
    await expect(create.locator('svg')).toHaveCount(1);
    const [createBox, headerBox, headingBox, searchBox] = await Promise.all([
      create.boundingBox(), panel.locator('header').boundingBox(), title.boundingBox(), panel.locator('.trk-search').boundingBox(),
    ]);
    expect(createBox!.x).toBeGreaterThanOrEqual(headingBox!.x + headingBox!.width);
    expect(Math.abs(headingBox!.x + headingBox!.width / 2 - headerBox!.x - headerBox!.width / 2)).toBeLessThan(1);
    expect(searchBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);
    expect(Math.abs(searchBox!.x - backBox!.x)).toBeLessThan(1);
    expect(Math.abs(searchBox!.x + searchBox!.width - createBox!.x - createBox!.width)).toBeLessThan(1);
  } else {
    await expect(create).toHaveText('Новый разговор', { useInnerText: true });
    await expect(create.locator('svg,.i,img')).toHaveCount(0);
  }
  await create.click();
  await expect(field).toHaveValue('');
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1,{timeout:45000});
  if (wide) {
    await expect(panel.locator('.as-history-list li[aria-current=true]')).toContainText('Разговор без вопроса');
    await expect(panel).toBeVisible();
    await expect(field).toBeInViewport({ ratio: 1 });
  } else await expect(panel).toHaveCount(0);
  await makeQuestion('Как решить уравнение с дробями?');
  if (!wide) await trigger.click();
  await expect(panel.locator('.as-history-list li[aria-current=true]')).toContainText('Как решить уравнение с дробями?');
  await panel.getByRole('heading').focus();
  await page.keyboard.press('Escape');
  await expect(field).toBeVisible();
  await expect(trigger).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('История ИИ: независимая прокрутка и смена режима при перестроении экрана', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL), 'Изолированные демо-данные');
  await page.setViewportSize({ width: 1440, height: 750 });
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const input = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect(input).toBeEditable();
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const thread = state.assistant.threads.find((item: { userId: string }) => item.userId === state.sessionUserId);
    for (let i = 1; i <= 25; i++) state.assistant.threads.push({
      ...thread, id: `history-rail-${i}`, title: `Задача ${i}`,
      updatedAt: new Date(Date.parse(thread.updatedAt) - 60_000 * i).toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await expect(input).toBeEditable();
  await input.fill('Черновик первого разговора');
  const trigger = page.getByRole('button', { name: 'История разговоров с ИИ-помощником' });
  await trigger.click();
  const pane = page.getByRole('complementary', { name: 'История ИИ-помощника' });
  const scroll = pane.locator('.as-history-scroll');
  const transcript = page.locator('.as-thread');
  const row = pane.getByRole('button', { name: 'Задача 25', exact: true });
  await expect(row).toBeVisible();
  const transcriptBefore = await transcript.evaluate(el => el.scrollTop);
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(row).toBeInViewport({ ratio: 1 });
  expect(await transcript.evaluate(el => el.scrollTop)).toBe(transcriptBefore);
  expect(await scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(input).toHaveValue('Черновик первого разговора');
  await page.setViewportSize({ width: 1100, height: 750 });
  await expect(input).toBeVisible();
  await expect(pane).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 1024, height: 750 });
  await expect(input).toBeHidden();
  await expect(pane).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 750 });
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('Черновик первого разговора');
  await pane.getByRole('button', { name: 'Закрыть историю' }).click();
  await expect(trigger).toBeFocused();
  await expectNoHorizontalScroll(page);
});

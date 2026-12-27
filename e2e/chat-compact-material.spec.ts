import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const material = (element: Locator) => element.evaluate(node => {
  const s = getComputedStyle(node);
  return { color: s.backgroundColor, image: s.backgroundImage, lens: s.backdropFilter || s.getPropertyValue('-webkit-backdrop-filter') };
});

test('Мобильная переписка: белый матовый холст без оптических слоев, ввод остаётся доступен', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop' || !!process.env.E2E_API_URL, 'Локальные компактные окна');
  await login(page, 'student');
  await page.goto('/me/chats');
  const list = page.getByRole('navigation', { name: 'Список переписок' });
  await expect(list.getByRole('link').first()).toBeVisible();
  expect(await material(list)).toMatchObject({color:'rgba(0, 0, 0, 0)', image:'none'});
  await expect(list).toHaveCSS('box-shadow','none');
  await expect(list).toHaveCSS('border-top-width','0px');
  await list.getByRole('link').first().click();
  const open = page.locator('.trk-chat-thread .tg.open');
  const log = page.getByRole('log');
  await expect(log).toBeVisible();
  for (const layer of [open, open.locator(':scope > .tg-main')]) {
    await expect.poll(() => material(layer)).toMatchObject({image:'none',lens:'none'});
    // Free rows need not paint another white card: verify the actual opaque
    // canvas behind the transparent layout layers.
    expect(await layer.evaluate(el=>{for(let node:Element|null=el;node;node=node.parentElement){const s=getComputedStyle(node);if(s.backgroundImage!=='none'||s.backdropFilter!=='none')return 'optics';if(s.backgroundColor!=='rgba(0, 0, 0, 0)')return s.backgroundColor;}return 'no canvas';})).toBe('rgb(255, 255, 255)');
  }
  expect(await open.evaluate(e => Math.abs(e.getBoundingClientRect().right - innerWidth))).toBeLessThanOrEqual(1);
  const head = open.locator('.tg-head');
  const composer = open.locator('.tr-chat-entry');
  for (const surface of [head, composer]) {
    expect(await material(surface)).toMatchObject({image:'none',lens:'none'});
    const r = await surface.boundingBox();
    expect(r!.height).toBeGreaterThanOrEqual(44);
  }
  expect((await material(head)).color).toBe('rgb(244, 244, 244)');
  expect((await material(composer)).color).toBe('rgb(255, 255, 255)');
  const mine = log.locator('.tg-msg.out').last();
  const incoming = log.locator('.tg-msg.in').last();
  await expect(mine).toBeVisible();
  await expect(incoming).toBeVisible();
  const ownMaterial = await material(mine);
  expect(ownMaterial).toEqual({color:'rgb(36, 36, 40)',image:'none',lens:'none'});
  expect(await material(incoming)).toEqual({color:'rgb(244, 244, 244)',image:'none',lens:'none'});
  await expect(mine.locator('.tg-text')).toHaveCSS('color', 'rgb(255, 255, 255)');
  const input = composer.locator('textarea');
  await input.tap();
  await expect(composer).toHaveCSS('outline-style','none');
  await input.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  await expect(composer).toHaveCSS('outline-style','solid');
  await composer.locator('textarea').fill('Можно уточнить время занятия?');
  await expect(composer.getByRole('button', { name: 'Отправить', exact: true })).toBeEnabled();
  expect((await log.boundingBox())!.y).toBeGreaterThanOrEqual((await head.boundingBox())!.y + (await head.boundingBox())!.height - 1);
  await expectNoHorizontalScroll(page);
});

test('Мобильный ИИ-чат: история и разговор используют один фон, историю можно закрыть', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop' || !!process.env.E2E_API_URL, 'Локальные компактные окна');
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const root = page.locator('.assistant-workspace > .tg-main');
  const input = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect(input).toBeVisible();
  expect(await material(root)).toMatchObject({image:'none',lens:'none'});
  expect(await root.evaluate(el=>{for(let node:Element|null=el;node;node=node.parentElement){const s=getComputedStyle(node);if(s.backgroundImage!=='none'||s.backdropFilter!=='none')return 'optics';if(s.backgroundColor!=='rgba(0, 0, 0, 0)')return s.backgroundColor;}return 'no canvas';})).toBe('rgb(255, 255, 255)');
  await page.getByRole('button', { name:'История разговоров с ИИ-помощником' }).click();
  const history = page.locator('.as-history-pane');
  await expect(history).toBeVisible();
  expect(await material(history)).toMatchObject({color:'rgb(255, 255, 255)',image:'none',lens:'none'});
  await expect(input).toBeHidden();
  await history.getByRole('button', { name:'Закрыть историю' }).click();
  await input.fill('Сколько будет восемь плюс два?');
  await expect(input).toHaveValue('Сколько будет восемь плюс два?');
});

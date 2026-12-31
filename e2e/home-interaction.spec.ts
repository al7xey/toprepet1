import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('Независимые быстрые ссылки, задача с подсказкой и переход к тесту', async ({page}) => {
  await page.goto('/');
  const links = page.getByRole('navigation', { name: 'Помощь с учёбой' });
  await expect(links.getByRole('link')).toHaveCount(3);
  await expect(links.locator('.lg-glide-lens')).toHaveCount(0);
  const sample = page.getByRole('article', {name:'Проверьте себя'});
  const answer = sample.getByRole('button', {name:'24'});
  await answer.press('Enter');
  await expect(sample.getByRole('status')).toContainText('Попробуйте ещё раз');
  await sample.getByRole('button', {name:'36'}).click();
  await expect(sample.getByRole('status')).toContainText('Верно!');
  await sample.getByRole('button', {name:'Ещё задача'}).click();
  await expect(sample.getByRole('group')).toHaveAccessibleName('75% от 160?');
  await expect(sample.getByRole('button', {pressed:true})).toHaveCount(0);
  await sample.getByRole('button', {name:'120'}).click();
  await expect(sample.getByRole('status')).toContainText('Верно!');
  await expectNoHorizontalScroll(page);
  await sample.getByRole('link', {name:'К тесту'}).click();
  await expect(page.getByRole('heading', {name:'Проценты от числа',exact:true})).toBeVisible();
});

test('Карточка приближается вместе с сердцем без усиления тени', async ({page}) => {
  test.skip(!!test.info().project.use.hasTouch, 'Наведение мыши');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/');
  const card = page.locator('.tutor-card').first();
  await card.scrollIntoViewIfNeeded();
  await page.mouse.move(0,0);
  await page.evaluate(() => document.fonts.ready);
  const width = async () => (await card.boundingBox())!.width;
  const start = await width();
  const shadow = await card.evaluate(el => getComputedStyle(el).boxShadow);
  await card.hover();
  await expect.poll(width).toBeGreaterThan(start * 1.01);
  await expect(card).toHaveCSS('box-shadow',shadow);
  await page.mouse.move(0,0);
  await expect.poll(width).toBeCloseTo(start,0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await card.hover();
  expect(await width()).toBeCloseTo(start,0);
});

for (const role of ['student','tutor'] as const) {
  test(role + ' — переписка открывается без соседнего списка и сохраняет поиск', async ({page})=>{
    await login(page,role);
    const base=role==='student'?'/me/chats':'/tutor/chats';
    await page.goto(base);
    const row=page.locator('.tg-row').first();
    const search=page.locator('.tg-tools input');
    const name=await row.locator('.tg-person-name').innerText();
    await search.fill(name);
    await row.click();
    await expect(page.locator('.tg-thread')).toBeVisible();
    await expect(page.locator('.tg-list')).toHaveCount(0);
    await expect(page.locator('.tg-main')).toBeInViewport();
    await expectNoHorizontalScroll(page);
    await page.locator('.tg-head .tg-back').click();
    await expect(search).toHaveValue(name);
    await expect(row).toContainText(name);
  });

  test(role + ' — прочтение всех уведомлений сохраняется после обновления', async ({page})=>{
    await login(page,role);
    const base=role==='student'?'/me':'/tutor';
    await page.goto(base+'/notifications');
    const all=page.getByRole('button',{name:'Прочитать все',exact:true});
    const rows=page.locator('.mr-notice');
    await expect(rows.first()).toBeVisible();
    await expect(all).toBeEnabled();
    await all.click();
    await expect(all).toHaveCount(0);
    await page.reload();
    await expect(rows.first()).toBeVisible();
    await expect(all).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });
}

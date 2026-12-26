import { expect, test } from '@playwright/test';
import { login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Линза остаётся на выбранной ссылке от нажатия до перехода', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const nav = page.locator('.sky-links');
  const link = nav.locator('a').last();
  await page.evaluate(() => document.fonts.ready);
  await link.hover();
  await expect.poll(() => link.evaluate(el => Math.abs((el as HTMLElement).offsetLeft -
    new DOMMatrixReadOnly(getComputedStyle(el.parentElement!, '::before').transform).e))).toBeLessThan(1);
  await page.mouse.down();
  const drift = await link.evaluate(async el => {
    const target = (el as HTMLElement).offsetLeft;
    const offsets = [];
    for (let frame = 0; frame < 8; frame++) {
      await new Promise(requestAnimationFrame);
      const lens = getComputedStyle(el.parentElement!, '::before');
      offsets.push(Math.abs(target - new DOMMatrixReadOnly(lens.transform).e));
    }
    return Math.max(...offsets);
  });
  await page.mouse.up();
  expect(drift).toBeLessThan(1);
  await expect(link).toHaveAttribute('aria-current', 'page');
});

test('Фильтры открываются, сбрасываются и закрываются с клавиатуры', async ({ page }) => {
  for (const [width, height] of [[320, 568], [390, 844], [667, 360], [768, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/teachers/');
    await expect(page.getByRole('searchbox')).toBeEnabled();
    const open = page.getByRole('button', { name: 'Фильтры', exact: true });
    await open.click();
    const sheet = page.getByRole('dialog');
    const reset = sheet.getByRole('button', { name: 'Сбросить', exact: true });
    const apply = sheet.getByRole('button', { name: 'Применить', exact: true });
    await expect(apply).toBeInViewport({ ratio: 1 });
    await expect(sheet.locator('.trh-fpage-cancel')).toHaveCSS('box-shadow', 'none');
    await expect(sheet.getByLabel('Длительность занятия')).toHaveCount(0);
    const format = sheet.getByRole('group', {name:'Формат занятий'});
    await format.getByRole('tab', {name:'Онлайн',exact:true}).click();
    await expect(format.getByRole('tab', {name:'Онлайн',exact:true})).toHaveAttribute('aria-selected', 'true');
    await sheet.getByRole('button', { name: 'Математика', exact: true }).click();
    await reset.click();
    await expect(reset).toBeDisabled();
    await apply.click();
    await open.click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
  }
});

test('Нейтральное сообщение, доступные кнопки и ввод в коротком окне', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  const message = page.locator('.tg-msg.out').first();
  await expect(message).toBeVisible();
  for (const [width, height] of [[320, 568], [390, 400], [768, 900], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    const rgb = await message.evaluate(node => getComputedStyle(node).backgroundColor.match(/\d+/g)?.slice(0, 3));
    expect(new Set(rgb).size).toBe(1);
    const input = page.getByRole('textbox', { name: 'Сообщение', exact: true });
    const send = page.locator('.tg-send').last();
    await expect(send).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(send.locator('.i-arrow-up')).toBeVisible();
    await input.fill('длинное сообщение '.repeat(15));
    await expect(send).toBeInViewport({ ratio: 1 });
    await expect(input).toBeInViewport();
  }
});

test('Стекло списка предметов движется между строками, галочка остаётся на выбранной', async ({page,isMobile}) => {
  test.skip(isMobile, 'Наведение мыши');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/learn');
  const trigger = page.getByLabel('Предмет',{exact:true});
  await trigger.click();
  const menu = page.locator('.p-study-subject-filter .trh-drop-menu');
  const current = menu.getByRole('button',{name:'Все предметы',exact:true});
  const alternative = menu.getByRole('button',{name:'Математика',exact:true});
  await expect(current).toHaveAttribute('aria-pressed','true');
  await alternative.hover();
  const lens = menu.locator('.trk-choice-optic');
  await expect.poll(async () => Math.abs((await lens.boundingBox())!.y - (await alternative.boundingBox())!.y)).toBeLessThan(2);
  await expect(current).toHaveAttribute('aria-pressed','true');
  await alternative.click();
  await expect(trigger).toHaveText('Математика');
  await trigger.click();
  await expect(alternative).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('В карточке предмет выше имени, рейтинг закреплён рядом с ценой', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.tutor-card--sketch').filter({ has: page.locator('.rt') }).first();
  const subject = card.locator('.tutor-card-subject-tag').first();
  const name = card.locator('.trh-tutor-name');
  await expect(subject).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect((await subject.boundingBox())!.y).toBeLessThan((await name.boundingBox())!.y);
  const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
  expect(await subject.evaluate(size)).toBeGreaterThan(await name.evaluate(size));
  const reviewInk = await card.evaluate(el => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--muted)';
    el.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(card.locator('.tutor-card-footer .trh-card-reviews .rt .i')).toHaveCSS('color', reviewInk);
});

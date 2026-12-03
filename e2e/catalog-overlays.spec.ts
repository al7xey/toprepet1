import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('фильтры: клавиатура остаётся в окне, Escape возвращает фокус', async ({ page }) => {
  await page.goto('/teachers');
  const trigger = page.getByRole('button', { name: 'Фильтры', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Фильтры' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('dialog:modal')).toHaveCount(1);
  await expect(dialog.getByRole('button', { name: 'Сбросить', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Английский язык', exact: true }).click();
  const originalViewport = page.viewportSize();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const lines = await dialog.locator('.trh-fpage-foot button').evaluateAll((buttons) => buttons.map((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      return range.getClientRects().length;
    }));
    expect(lines, `подписи кнопок на ${width} px`).toEqual([1]);
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
  await dialog.getByRole('button', { name: 'Применить', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Отменить' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Применить', exact: true })).toBeFocused();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.map((item) => item.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
});

test('фильтры сохраняют черновик только по кнопке «Применить»', async ({ page }) => {
  await page.goto('/teachers?query=Анна');
  const trigger = page.getByRole('button', { name: /^Фильтры/ });
  const dialog = page.getByRole('dialog', { name: 'Фильтры' });
  await trigger.click();
  const english = dialog.getByRole('checkbox', { name: 'Английский язык', exact: true });
  await english.click();
  await expect(page).not.toHaveURL(/subject=/);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(english).not.toBeChecked();
  await english.click();
  await dialog.getByLabel('До, ₽').fill('3500');
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).toHaveURL(/subject=.*priceMax=3500/);
  await expect(trigger).toHaveAttribute('data-active', 'true');
  await expect(trigger).toHaveAccessibleName('Фильтры');
  await expect(page.getByRole('list', { name: 'Выбранные фильтры' })).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Сбросить', exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/priceMax=3500/);
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).not.toHaveURL(/subject=|priceMax=/);
  await expect(page.getByRole('searchbox')).toHaveValue('Анна');
});

test('сортировка: вертикальный переключатель перетаскивается, фокус возвращается после применения и Escape', async ({ page, browserName }, testInfo) => {
  await page.goto('/teachers');
  const trigger = page.locator('button[title="Сортировка"]');
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Сортировка' });
  const selected = panel.getByRole('tab', { name: 'По умолчанию', exact: true });
  const bounds = (await selected.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  const cheaperBox = (await panel.getByRole('tab', { name: 'Дешевле', exact: true }).boundingBox())!;
  const distance = cheaperBox.y + cheaperBox.height / 2 - y;
  await expect(panel.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
  const touch = testInfo.project.use.hasTouch && browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  if (touch) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (const delta of [8, 16, 24, 32, distance]) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + delta }] });
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + distance, { steps: 6 });
  }
  await expect(panel.locator('.trk-seg')).toHaveClass(/is-dragging/);
  if (touch) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
  } else await page.mouse.up();
  const cheaper = panel.getByRole('tab', { name: 'Дешевле', exact: true });
  await expect(cheaper).toHaveAttribute('aria-selected', 'true');
  await expect(page).not.toHaveURL(/sort=price_asc/);
  const apply = panel.getByRole('button', { name: 'Применить', exact: true });
  if (touch) await apply.tap();
  else await apply.click();
  await expect(page).toHaveURL(/sort=price_asc/);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-label', 'Сортировка: Сначала дешевле');
  await page.keyboard.press('Enter');
  await cheaper.focus();
  await page.keyboard.press('ArrowDown');
  await expect(panel.getByRole('tab', { name: 'Дороже', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/sort=price_asc/);
});

test('нижняя панель закрывается движением вниз за ручку', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/teachers');
  const trigger = page.getByRole('button', { name: 'Цена', exact: true });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Цена', exact: true });
  const cancel = panel.getByRole('button', { name: 'Отменить', exact: true });
  await expect(cancel).toHaveCSS('outline-style', 'none');
  const head = panel.locator('.trh-fpage-head');
  const bounds = (await head.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 85, { steps: 8 });
  await expect(panel).toHaveCSS('translate', '0px 85px');
  await page.mouse.up();
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('быстрые фильтры открывают свои разделы, а панель прокручивается целиком', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/teachers');
  const bar = page.getByRole('region', { name: 'Фильтры каталога' });
  const filter = bar.getByRole('button', { name: /^Фильтры/ });
  const sort = bar.getByRole('button', { name: /^Сортировка/ });
  await expect(bar.getByRole('button')).toHaveText(['', '', 'Цена', 'Бесплатное знакомство', 'Предмет']);
  await expect(filter).toHaveCSS('width', '40px');

  const card = page.locator('.tutor-card').first();
  const bounds = await card.boundingBox();
  expect(Math.abs(bounds!.height - bounds!.width * 4 / 3)).toBeLessThan(1);
  await expect(card.locator('.rt .i path')).toHaveCSS('fill', 'rgb(242, 106, 46)');
  await expect(card.locator('.tutor-card-review-label')).toHaveText('1 отзыв');
  await expect(card.locator('.trh-tutor-name')).toHaveCSS('font-weight', '500');
  const panel = card.locator('.tutor-card-info');
  await expect(panel).toHaveCSS('border-top-left-radius', '20px');
  await expect(panel).toHaveCSS('border-top-right-radius', '20px');
  await expect(panel).toHaveCSS('border-bottom-left-radius', '32px');
  await expect(panel).toHaveCSS('border-bottom-right-radius', '32px');
  const [photoBounds, panelBounds] = await Promise.all([card.locator('.tutor-card-photo img').boundingBox(), panel.boundingBox()]);
  expect(Math.abs(photoBounds!.x - bounds!.x)).toBeLessThan(1);
  expect(Math.abs(photoBounds!.width - bounds!.width)).toBeLessThan(1);
  expect(photoBounds!.y + photoBounds!.height - panelBounds!.y).toBeGreaterThanOrEqual(19.5);
  await expect(card.locator('.tutor-card-info')).toHaveCSS('border-top-width', '1px');
  await expect(card.locator('.tutor-card-subject strong').first()).toHaveCSS('font-weight', '750');
  const newCard = page.locator('.tutor-card').filter({ hasText: 'New' }).first();
  const newBounds = (await newCard.boundingBox())!;
  expect(Math.abs(newBounds.height - bounds!.height)).toBeLessThan(1);
  await expect(page.locator('.trh-grid')).toHaveCSS('gap', '8px');
  await expect(card.locator('.tutor-card-subject strong').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const [subject, name] = await Promise.all(['.tutor-card-subject', '.trh-tutor-name'].map((selector) => card.locator(selector).boundingBox()));
  expect(subject!.y + subject!.height).toBeLessThan(name!.y);

  await bar.getByRole('button', { name: 'Цена', exact: true }).click();
  const price = page.getByRole('dialog', { name: 'Цена', exact: true });
  await expect(price.getByLabel('До, ₽')).toHaveCSS('font-size', '16px');
  await expect(price.getByRole('checkbox', { name: 'Английский язык', exact: true })).toHaveCount(0);
  await price.getByRole('button', { name: 'До 1 000 ₽' }).click();
  await price.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).toHaveURL(/priceMax=1000/);

  await bar.getByRole('button', { name: 'Бесплатное знакомство', exact: true }).click();
  const intro = page.getByRole('dialog', { name: 'Бесплатное знакомство', exact: true });
  await expect(intro.getByLabel('До, ₽')).toHaveCount(0);
  await intro.getByRole('button', { name: 'Только с бесплатным знакомством' }).click();
  await intro.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).toHaveURL(/intro=1/);

  await bar.getByRole('button', { name: 'Предмет', exact: true }).click();
  const subjectDialog = page.getByRole('dialog', { name: 'Предмет', exact: true });
  await expect(subjectDialog.getByLabel('До, ₽')).toHaveCount(0);
  await subjectDialog.getByRole('checkbox', { name: 'Английский язык', exact: true }).click();
  await subjectDialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).toHaveURL(/subject=/);
  await expect(page).toHaveURL(/priceMax=1000/);
  await expect(page).toHaveURL(/intro=1/);
  await expect(filter).toHaveAttribute('data-active', 'true');
  await expect(filter).toHaveText('');

  await bar.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
  const barBox = (await bar.boundingBox())!;
  for (const control of [filter, sort]) {
    const box = (await control.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(barBox.x + 1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('общие фильтры показывают популярные предметы и применяют несколько предметов сразу', async ({ page }) => {
  await page.goto('/teachers');
  const trigger = page.getByRole('button', { name: 'Фильтры', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры' });
  await expect(dialog.getByRole('checkbox')).toHaveCount(4);
  await dialog.getByRole('checkbox', { name: 'Английский язык', exact: true }).check();
  await dialog.getByRole('button', { name: 'Все', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Физика', exact: true }).check();
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.getAll('subject')).toEqual(['Английский язык', 'Физика']);
  await expect(page.getByRole('region', { name: 'Преподаватели', exact: true })).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.tutor-card').filter({ hasText: 'Анастасия' }).first()).toBeVisible();
  await expect(page.locator('.tutor-card').filter({ hasText: 'Физика' }).first()).toBeVisible();
  await trigger.click();
  await expect(dialog.getByRole('checkbox', { name: 'Физика', exact: true })).toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
});

test('отмена сбрасывает свежий черновик, нижняя кнопка закреплена на белом фоне', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/teachers');
  const bar = page.getByRole('region', { name: 'Фильтры каталога' });
  await bar.getByRole('button', { name: 'Фильтры', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  const english = panel.getByRole('checkbox', { name: 'Английский язык', exact: true });
  await english.check();
  await panel.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(english).not.toBeChecked();
  await expect(panel.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Сбросить', exact: true })).toHaveCount(0);
  const preset = panel.getByRole('button', { name: 'До 1 000 ₽', exact: true });
  const radius = await preset.evaluate((node) => getComputedStyle(node).borderRadius);
  await preset.click();
  await expect(preset).toHaveCSS('border-radius', radius);
  await panel.getByRole('button', { name: 'Все', exact: true }).click();
  await panel.locator('.trh-fpage-body').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  const footer = panel.locator('.trh-fpage-foot');
  await expect(footer).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const [dialogBox, footerBox, buttonBox] = await Promise.all([
    panel.boundingBox(), footer.boundingBox(), panel.getByRole('button', { name: 'Применить', exact: true }).boundingBox(),
  ]);
  expect(Math.abs(footerBox!.y + footerBox!.height - dialogBox!.y - dialogBox!.height)).toBeLessThan(1);
  expect(footerBox!.y + footerBox!.height - buttonBox!.y - buttonBox!.height).toBeGreaterThanOrEqual(24);
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).toHaveCSS('overflow-y', 'visible');

  await bar.getByRole('button', { name: 'Сортировка: Рекомендуемые', exact: true }).click();
  const sortPanel = page.getByRole('dialog', { name: 'Сортировка', exact: true });
  await sortPanel.getByRole('tab', { name: 'Дороже', exact: true }).click();
  await sortPanel.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect(sortPanel.getByRole('tab', { name: 'По умолчанию', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(sortPanel.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
});

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { login } from './helpers';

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
  await dialog.getByRole('button', { name: 'Английский язык', exact: true }).click();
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
  await expect(dialog.getByRole('button', { name: 'Отмена' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Применить', exact: true })).toBeFocused();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
  expect(result.violations.map((item) => item.id)).toEqual([]);
});

test('фильтры сохраняют черновик только по кнопке «Применить»', async ({ page }) => {
  await page.goto('/teachers?query=Анна');
  const trigger = page.getByRole('button', { name: /^Фильтры/ });
  const dialog = page.getByRole('dialog', { name: 'Фильтры' });
  await trigger.click();
  const english = dialog.getByRole('button', { name: 'Английский язык', exact: true });
  await english.click();
  await expect(page).not.toHaveURL(/subject=/);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(english).toHaveAttribute('aria-pressed', 'false');
  await english.click();
  await dialog.getByLabel('До, ₽').fill('3500');
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).toHaveURL(/subject=.*priceMax=3500/);
  await expect(trigger).toHaveAttribute('data-active', 'true');
  await expect(trigger).toHaveAccessibleName('Фильтры');
  await expect(page.getByRole('list', { name: 'Выбранные фильтры' })).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await english.click();
  await dialog.getByLabel('До, ₽').fill('');
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/subject=.*priceMax=3500/);

  await trigger.click();
  await expect(english).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('До, ₽')).toHaveValue('3500');
  await english.click();
  await dialog.getByLabel('До, ₽').fill('');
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
  const cancel = panel.getByRole('button', { name: 'Отмена', exact: true });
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
  await expect(bar.getByRole('button')).toHaveText(['', '', 'Цена', 'Предмет', 'Бесплатное знакомство']);
  await expect(filter).toHaveCSS('width', '40px');

  const card = page.locator('.tutor-card').first();
  const bounds = await card.boundingBox();
  expect(Math.abs(bounds!.height - bounds!.width * 4 / 3)).toBeLessThan(1);
  await expect(card.locator('.rt .i path')).toHaveCSS('fill', 'rgb(242, 106, 46)');
  await expect(card.locator('.tutor-card-review-label')).toHaveText('1 отзыв');
  await expect(card.locator('.trh-tutor-name')).toHaveCSS('font-weight', '600');
  const info = card.locator('.tutor-card-info');
  await expect(info).toHaveCSS('background-image', /^linear-gradient/);
  const [photoBounds, infoBounds] = await Promise.all([
    card.locator('.tutor-card-photo img').boundingBox(),
    info.boundingBox(),
  ]);
  for (const edge of ['x', 'y', 'width'] as const) {
    expect(Math.abs(photoBounds![edge] - bounds![edge])).toBeLessThan(1);
  }
  expect(Math.abs(photoBounds!.y + photoBounds!.height - infoBounds!.y)).toBeLessThan(1);
  expect(infoBounds!.height).toBeGreaterThan(0);
  await expect(card.getByRole('button')).toHaveCount(0);
  await expect(card.locator('.tutor-card-subject')).toHaveCSS('white-space', 'nowrap');
  const newCard = page.locator('.tutor-card').filter({ hasText: 'New' }).first();
  const newBounds = (await newCard.boundingBox())!;
  expect(Math.abs(newBounds.height - bounds!.height)).toBeLessThan(1);
  await expect(page.locator('.trh-grid')).toHaveCSS('gap', '8px');
  await expect(card.locator('.tutor-card-subject')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const [subject, name] = await Promise.all(['.tutor-card-subject', '.trh-tutor-name'].map((selector) => card.locator(selector).boundingBox()));
  expect(subject!.y + subject!.height).toBeLessThan(name!.y);

  await bar.getByRole('button', { name: 'Цена', exact: true }).click();
  const price = page.getByRole('dialog', { name: 'Цена', exact: true });
  await expect(price.getByLabel('До, ₽')).toHaveCSS('font-size', '16px');
  await expect(price.locator('.trh-filter-prices label')).toHaveCount(2);
  await expect(price.locator('.trh-filter-prices label').first()).toHaveCSS('border-radius', '12px');
  await expect(price.getByLabel('От, ₽')).toHaveValue('550');
  await expect(price.getByLabel('До, ₽')).toHaveValue('4950');
  await expect(price.getByRole('slider', { name: 'Цена от' })).toHaveAttribute('min', '550');
  await expect(price.getByRole('slider', { name: 'Цена до' })).toHaveAttribute('max', '4950');
  await expect(price.locator('.trh-fpage-head')).toHaveCSS('border-bottom-width', '0px');
  await expect(price.getByRole('checkbox', { name: 'Английский язык', exact: true })).toHaveCount(0);
  await price.getByRole('button', { name: 'До 1 000 ₽' }).click();
  await price.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).toHaveURL(/priceMax=1000/);

  await bar.getByRole('button', { name: 'Предмет', exact: true }).click();
  const subjectDialog = page.getByRole('dialog', { name: 'Предмет', exact: true });
  await expect(subjectDialog.getByLabel('До, ₽')).toHaveCount(0);
  const chips = subjectDialog.locator('.trh-subject-preview button:visible');
  await expect.poll(() => chips.count()).toBeGreaterThan(6);
  const chipBoxes = await chips.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
  expect(new Set(chipBoxes.map((box) => box.top)).size).toBeLessThanOrEqual(3);
  expect(chipBoxes[1].top).toBe(chipBoxes[0].top);
  expect(chipBoxes[1].left - chipBoxes[0].right).toBe(8);
  await subjectDialog.getByRole('button', { name: 'Английский язык', exact: true }).click();
  await subjectDialog.getByRole('button', { name: 'Все', exact: true }).click();
  await expect(subjectDialog.getByRole('checkbox', { name: 'Английский язык', exact: true })).toBeChecked();
  await subjectDialog.getByRole('button', { name: 'Назад к фильтрам' }).click();
  await subjectDialog.getByRole('button', { name: 'Применить', exact: true }).click();

  const intro = bar.getByRole('button', { name: 'Бесплатное знакомство', exact: true });
  await intro.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(intro).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/intro=1/);
  await intro.click();
  await expect(page).not.toHaveURL(/intro=/);
  await expect(page).toHaveURL(/subject=/);
  await expect(page).toHaveURL(/priceMax=1000/);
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

test('границы цены учитывают весь каталог при поиске по имени', async ({ page }) => {
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v3';
    const state = JSON.parse(localStorage.getItem(key)!);
    const tutor = state.tutors.filter((item: { status: string }) => item.status === 'published').at(-1);
    tutor.price = 7000;
    tutor.studentPrice = 7700;
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/teachers?query=Анастасия');
  await page.getByRole('button', { name: 'Цена', exact: true }).click();
  const price = page.getByRole('dialog', { name: 'Цена', exact: true });
  await expect(price.getByLabel('До, ₽')).toHaveValue('7700');
  await expect(price.getByLabel('От, ₽')).toHaveValue('550');
  const upper = price.getByRole('slider', { name: 'Цена до' });
  await upper.press('ArrowLeft');
  await expect(price.getByLabel('До, ₽')).toHaveValue('7699');
  await upper.press('End');
  await price.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(page).not.toHaveURL(/priceMax=/);
  await expect(page.getByRole('searchbox')).toHaveValue('Анастасия');
});

test('популярные предметы выбираются чипами, «Все» открывает отдельный список', async ({ page }) => {
  await page.goto('/teachers');
  const trigger = page.getByRole('button', { name: 'Фильтры', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  const all = dialog.getByRole('button', { name: 'Все', exact: true });
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect.poll(() => dialog.locator('.trh-subject-preview button:visible').count()).toBeGreaterThan(6);
  await expect(dialog.getByRole('button', { name: 'Литература', exact: true, pressed: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Английский язык', exact: true }).click();
  await dialog.getByRole('button', { name: 'До 1 000 ₽', exact: true }).click();
  await all.click();

  const subjectList = page.getByRole('dialog', { name: 'Предмет', exact: true });
  const literature = subjectList.getByRole('checkbox', { name: 'Литература', exact: true });
  const applySubjects = subjectList.getByRole('button', { name: 'Применить', exact: true });
  await expect(subjectList.getByLabel('До, ₽')).toHaveCount(0);
  await expect(subjectList.getByRole('checkbox', { name: 'Английский язык', exact: true })).toBeChecked();
  await expect(applySubjects).toBeDisabled();
  await literature.check();
  await subjectList.getByRole('button', { name: 'Назад к фильтрам' }).click();
  await expect(all).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Литература', exact: true, pressed: true })).toHaveCount(0);
  await all.click();
  await expect(literature).not.toBeChecked();
  await literature.check();
  await applySubjects.click();

  await expect(dialog.getByRole('button', { name: 'Литература', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('До, ₽')).toHaveValue('1000');
  await expect(page).not.toHaveURL(/subject=|priceMax=/);
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.getAll('subject')).toEqual(['Английский язык', 'Литература']);
  await expect(page).toHaveURL(/priceMax=1000/);
  await trigger.click();
  await expect(dialog.getByRole('button', { name: 'Литература', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
});

test('«Отмена» закрывает черновик, нижняя кнопка закреплена на белом фоне', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/teachers');
  const bar = page.getByRole('region', { name: 'Фильтры каталога' });
  const filter = bar.getByRole('button', { name: 'Фильтры', exact: true });
  await filter.click();
  const panel = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  const english = panel.getByRole('button', { name: 'Английский язык', exact: true });
  await english.click();
  await panel.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('body')).toHaveCSS('overflow-y', 'visible');

  await filter.click();
  await expect(english).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Сбросить', exact: true })).toHaveCount(0);
  const preset = panel.getByRole('button', { name: 'До 1 000 ₽', exact: true });
  const radius = await preset.evaluate((node) => getComputedStyle(node).borderRadius);
  await preset.click();
  await expect(preset).toHaveCSS('border-radius', radius);
  await panel.locator('.trh-fpage-body').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  const footer = panel.locator('.trh-fpage-foot');
  await expect(footer).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(footer).toHaveCSS('border-top-width', '0px');
  const [dialogBox, footerBox, buttonBox] = await Promise.all([
    panel.boundingBox(), footer.boundingBox(), panel.getByRole('button', { name: 'Применить', exact: true }).boundingBox(),
  ]);
  expect(Math.abs(footerBox!.y + footerBox!.height - dialogBox!.y - dialogBox!.height)).toBeLessThan(1);
  expect(footerBox!.y + footerBox!.height - buttonBox!.y - buttonBox!.height).toBeGreaterThanOrEqual(24);
  await page.keyboard.press('Escape');

  const sort = bar.getByRole('button', { name: 'Сортировка: Рекомендуемые', exact: true });
  await sort.click();
  const sortPanel = page.getByRole('dialog', { name: 'Сортировка', exact: true });
  await sortPanel.getByRole('tab', { name: 'Дороже', exact: true }).click();
  await sortPanel.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(sortPanel).toHaveCount(0);
  await expect(page).not.toHaveURL(/sort=/);
  await expect(sort).toBeFocused();
});


test('каталог на телефоне: целое фото, один предмет, белая цена и плотные фильтры', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/teachers/?sort=price_desc');
  await expect(page.getByRole('searchbox')).toHaveCSS('font-size', '16px');
  await page.getByRole('searchbox').fill('Григорий');
  await page.getByRole('searchbox').press('Enter');
  const card = page.locator('.tutor-card').filter({ hasText: 'Григорий' });
  await expect(card).toBeVisible();
  await expect(card.locator('img')).toHaveCSS('object-fit', 'contain');
  await expect(card.locator('img')).toHaveCSS('object-position', '50% 50%');
  await expect(card.locator('.tutor-card-subject')).toHaveText('География');
  await expect(card.locator('.tutor-card-subject')).toHaveCSS('white-space', 'nowrap');
  await expect(card.locator('.trh-price')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(card.locator('.trh-price')).toHaveCSS('background-color', 'rgb(242, 106, 46)');
  await expect(card.locator('.trh-price')).toHaveCSS('border-radius', '999px');

  await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  await expect(dialog.getByLabel('От, ₽')).toHaveCSS('font-size', '16px');
  const positions = await dialog.locator('.trh-subject-preview button:visible').evaluateAll(async (buttons) => {
    await document.fonts.ready;
    return Object.fromEntries(buttons.map((button) => [button.textContent, button.getBoundingClientRect().top]));
  });
  expect(positions['Физика']).toBe(positions['Математика']);
  const rows = [...new Set(Object.values(positions))].sort((a, b) => a - b);
  expect(rows).toHaveLength(3);
  expect(Object.values(positions).filter((top) => top === rows[2]).length).toBeGreaterThanOrEqual(3);
  await expect(dialog.locator('.trh-fpage-foot')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#ffffff');
});

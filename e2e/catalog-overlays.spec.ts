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
  await expect(dialog.getByRole('button', { name: 'Закрыть фильтры' })).toBeFocused();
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
  await page.goto('/teachers?query=Екатерина');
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
  await dialog.getByLabel('До, ₽').fill('2000');
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).toHaveURL(/subject=.*priceMax=2000/);
  await expect(trigger).toHaveAttribute('data-active', 'true');
  await expect(trigger).toHaveAccessibleName('Фильтры');
  await expect(page.getByRole('list', { name: 'Выбранные фильтры' })).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await english.click();
  await dialog.getByLabel('До, ₽').fill('');
  await dialog.getByRole('button', { name: 'Закрыть фильтры', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/subject=.*priceMax=2000/);

  await trigger.click();
  await expect(english).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('До, ₽')).toHaveValue('2000');
  await english.click();
  await dialog.getByLabel('До, ₽').fill('');
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page).not.toHaveURL(/subject=|priceMax=/);
  await expect(page.getByRole('searchbox')).toHaveValue('Екатерина');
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

test('касание кнопки сортировки не открывает анкету под панелью', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, 'только сенсорный экран');
  await page.goto('/teachers');
  const trigger = page.locator('button[title="Сортировка"]');
  await trigger.tap();
  const panel = page.getByRole('dialog', { name: 'Сортировка' });
  await panel.getByRole('tab', { name: 'Дешевле', exact: true }).tap();
  await page.evaluate(() => {
    document.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('a.tutor-card')) document.documentElement.dataset.sortTapLeak = 'true';
    }, { capture: true });
  });
  await panel.getByRole('button', { name: 'Применить', exact: true }).tap();
  await expect(page).toHaveURL(/\/teachers\/?.*sort=price_asc/);
  await expect(panel).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-sort-tap-leak', 'true');
  await expect(trigger).toBeFocused();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`нижняя панель: жест и возврат фокуса (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/teachers');
    const trigger = page.getByRole('button', { name: 'Цена', exact: true });
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Цена', exact: true });
    const cancel = panel.getByRole('button', { name: 'Закрыть фильтры', exact: true });
    await expect(cancel).toHaveCSS('outline-style', 'none');
    const head = panel.locator('.trh-fpage-head');
    const handle = await head.evaluate(node => getComputedStyle(node, '::before').content);
    expect(handle === 'none').toBe(reducedMotion === 'reduce');

    const bounds = (await head.boundingBox())!;
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + 10;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 85, { steps: 8 });
    await expect(panel).toHaveCSS('translate', reducedMotion === 'reduce' ? 'none' : '0px 85px');
    await page.mouse.up();
    if (reducedMotion === 'reduce') {
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

test('быстрые фильтры открывают свои разделы и помещаются на узком экране', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/teachers');
  const bar = page.getByRole('region', { name: 'Фильтры каталога' });
  const filter = bar.getByRole('button', { name: /^Фильтры/ });
  const sort = bar.getByRole('button', { name: /^Сортировка/ });
  const ready = bar.getByRole('button', { name: 'Готовы помочь сейчас', exact: true });
  await expect(bar.getByRole('button')).toHaveText(['', '', 'Цена', 'Предмет', 'Бесплатное знакомство', 'Готовы помочь сейчас']);
  await expect(ready).toHaveAttribute('aria-pressed', 'false');
  for (const control of [filter, sort]) {
    const target = await control.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(44);
    expect(target!.height).toBeGreaterThanOrEqual(44);
  }

  const cards = page.locator('.tutor-card');
  const card = cards.first();
  await expect(card).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const bounds = (await card.boundingBox())!;
  const second = (await cards.nth(1).boundingBox())!;
  expect(bounds.width).toBeCloseTo((await page.locator('.trh-grid').boundingBox())!.width, 0);
  expect(second.x).toBeCloseTo(bounds.x, 0);
  expect(second.width).toBeCloseTo(bounds.width, 0);
  expect(second.y).toBeGreaterThan(bounds.y + bounds.height);

  const rated = cards.filter({ hasText: 'Екатерина Морозова' });
  const rating = rated.getByLabel(/^Оценка [\d,.]+ из 5$/);
  await expect(rating).toBeVisible();
  await expect(rating.locator('[data-icon="star-on"]')).toBeVisible();
  await expect(rated.locator('.tutor-card-review-label')).toHaveText('1 отзыв');
  await expect(rated.locator('.tutor-card-subject-tag')).toHaveText(['Английский язык']);
  // В карточке нет отметки «Бесплатное знакомство»: она есть только в фильтрах и в анкете.
  await expect(card.locator('.tutor-card-intro')).toHaveCount(0);
  await expect(card.locator('.tutor-card-experience')).toHaveText('Опыт 5 лет');
  await expect(card.locator('.trh-price')).toHaveText(/^\d[\d\s]*₽\s*\/\s*час$/);
  const [photo, subject, name] = await Promise.all(
    ['.tutor-card-photo img', '.tutor-card-subject', '.trh-tutor-name'].map((selector) => card.locator(selector).boundingBox()),
  );
  // На 320 px миниатюра не занимает текстовую колонку, а имя читается до предмета.
  expect(photo!.width).toBeCloseTo(72, 0);
  expect(photo!.height).toBeCloseTo(photo!.width, 0);
  expect(photo!.x + photo!.width).toBeLessThan(Math.min(subject!.x, name!.x));
  expect(name!.y + name!.height).toBeLessThanOrEqual(subject!.y + 1);
  await expect(card.getByRole('button')).toHaveCount(0);
  // Не придумываем оценку и не повторяем пустой статус в каждой карточке.
  const unrated = cards.filter({ hasText: 'Анна Соколова' }).first();
  await expect(unrated).toBeVisible();
  await expect(unrated.locator('.trh-card-reviews, .tutor-card-review-label')).toHaveCount(0);

  await bar.getByRole('button', { name: 'Цена', exact: true }).click();
  const price = page.getByRole('dialog', { name: 'Цена', exact: true });
  await expect(price.getByLabel('До, ₽')).toHaveCSS('font-size', '16px');
  await expect(price.locator('.trh-filter-prices label')).toHaveCount(2);
  const upperRadius = await price.locator('.trh-filter-prices label').first().evaluate(field => {
    const styles = getComputedStyle(field);
    return { effective: styles.borderTopLeftRadius, token: styles.getPropertyValue('--field-radius').trim() };
  });
  expect(upperRadius.effective).toBe(upperRadius.token);
  expect(Number.parseFloat(upperRadius.effective)).toBeGreaterThanOrEqual(22);
  await expect(price.getByLabel('От, ₽')).toHaveValue('900');
  await expect(price.getByLabel('До, ₽')).toHaveValue('2200');
  await expect(price.getByRole('slider', { name: 'Цена от' })).toHaveAttribute('min', '900');
  await expect(price.getByRole('slider', { name: 'Цена до' })).toHaveAttribute('max', '2200');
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
  expect(chipBoxes.every((box) => box.right <= 320)).toBe(true);
  expect(chipBoxes[1].top).toBe(chipBoxes[0].top);
  expect(chipBoxes[1].left - chipBoxes[0].right).toBe(8);
  await subjectDialog.getByRole('button', { name: 'Английский язык', exact: true }).click();
  await subjectDialog.getByRole('button', { name: 'Все предметы', exact: true }).click();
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

  const barBox = (await bar.boundingBox())!;
  const targets = await bar.getByRole('button').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
  for (const [index, target] of targets.entries()) {
    expect(target.left).toBeGreaterThanOrEqual(barBox.x - 1);
    expect(target.right).toBeLessThanOrEqual(barBox.x + barBox.width + 1);
    expect(target.top).toBeGreaterThanOrEqual(barBox.y - 1);
    expect(target.bottom).toBeLessThanOrEqual(barBox.y + barBox.height + 1);
    const overlaps = targets.slice(index + 1).some(other =>
      target.right - 1 > other.left && target.left + 1 < other.right &&
      target.bottom - 1 > other.top && target.top + 1 < other.bottom);
    expect(overlaps).toBe(false);
  }
  await expect(ready).toBeInViewport();
  await ready.click();
  await expect(ready).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/[?&]ready=1/);
  await expect(page).toHaveURL(/subject=/);
  await expect(page).toHaveURL(/priceMax=1000/);
  await ready.click();
  await expect(ready).toHaveAttribute('aria-pressed', 'false');
  await expect(page).not.toHaveURL(/[?&]ready=/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('границы цены учитывают весь каталог при поиске по имени', async ({ page }) => {
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const tutor = state.tutors.filter((item: { status: string }) => item.status === 'published').at(-1);
    tutor.price = 7000;
    tutor.studentPrice = 7700;
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/teachers?query=Екатерина');
  await page.getByRole('button', { name: 'Цена', exact: true }).click();
  const price = page.getByRole('dialog', { name: 'Цена', exact: true });
  await expect(price.getByLabel('До, ₽')).toHaveValue('7700');
  await expect(price.getByLabel('От, ₽')).toHaveValue('1100');
  const upper = price.getByRole('slider', { name: 'Цена до' });
  await upper.press('ArrowLeft');
  await expect(price.getByLabel('До, ₽')).toHaveValue('7699');
  await upper.press('End');
  await price.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(page).not.toHaveURL(/priceMax=/);
  await expect(page.getByRole('searchbox')).toHaveValue('Екатерина');
});

test('популярные предметы выбираются чипами, «Все» открывает отдельный список', async ({ page }) => {
  await page.goto('/teachers');
  const trigger = page.getByRole('button', { name: 'Фильтры', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  const all = dialog.getByRole('button', { name: 'Все предметы', exact: true });
  await expect(all).toHaveClass(/\bbtn-line\b/);
  await expect(all).toHaveCSS('text-decoration-line', 'none');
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
  await panel.getByRole('button', { name: 'Закрыть фильтры', exact: true }).click();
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
  await sortPanel.getByRole('button', { name: 'Закрыть фильтры', exact: true }).click();
  await expect(sortPanel).toHaveCount(0);
  await expect(page).not.toHaveURL(/sort=/);
  await expect(sort).toBeFocused();
});


test('каталог на телефоне: небольшое фото, все предметы, адаптивная цена и плотные фильтры', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/teachers/?sort=price_desc');
  await expect(page.getByRole('searchbox')).toHaveCSS('font-size', '16px');
  await page.getByRole('searchbox').fill('Ольга Васильева');
  await page.getByRole('searchbox').press('Enter');
  const card = page.locator('.tutor-card').filter({ hasText: 'Ольга Васильева' });
  await expect(card).toBeVisible();
  await expect(card.locator('img')).toHaveCSS('object-fit', 'cover');
  await expect(card.locator('img')).toHaveCSS('object-position', '50% 50%');
  await expect(card.locator('.tutor-card-subject-tag')).toHaveText(['Начальные классы']);
  await expect(card.locator('.trh-price')).not.toHaveCSS('background-color', 'rgb(242, 106, 46)');
  await expect(card.locator('.trh-price')).toHaveCSS('border-radius', '22px');

  await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  await expect(dialog.getByLabel('От, ₽')).toHaveCSS('font-size', '16px');
  const chips = dialog.locator('.trh-subject-preview button');
  await expect(chips).toHaveText([
    'Математика', 'Русский язык', 'Обществознание', 'Информатика', 'Физика',
    'Биология', 'Химия', 'История', 'Английский язык',
  ]);
  const fits = await chips.evaluateAll((buttons) =>
    buttons.every((button) => button.getBoundingClientRect().right <= innerWidth));
  expect(fits).toBe(true);
  await expect(dialog.locator('.trh-fpage-foot')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(dialog).toHaveCSS('background-image', /linear-gradient.*rgba/);
  await expect(dialog).not.toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#ffffff');
});

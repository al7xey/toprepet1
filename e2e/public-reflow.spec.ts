import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('Каталог: быстрые фильтры не скрыты, в короткой панели доступны цена и действие', async ({ page }) => {
  await page.goto('/teachers/?subject=' + encodeURIComponent('Математика'));
  const bar = page.getByRole('region', { name: 'Фильтры каталога' });
  const ready = bar.getByRole('button', { name: 'Готовы помочь сейчас' });
  await expect(ready).toBeVisible();
  await expect(ready).toHaveAttribute('aria-pressed', 'false');
  const geometry = await bar.evaluate(node => {
    const buttons = [...node.querySelectorAll('button')];
    const tops = buttons.map(item => item.getBoundingClientRect().top);
    return {
      count: buttons.length,
      topSpread: Math.max(...tops) - Math.min(...tops),
      nowrap: buttons.every(item => getComputedStyle(item).whiteSpace === 'nowrap' && item.scrollWidth <= item.clientWidth + 1),
      overflow: node.scrollWidth - node.clientWidth,
    };
  });
  expect(geometry.count).toBe(6);
  expect(geometry.topSpread).toBeLessThan(2);
  expect(geometry.nowrap).toBe(true);
  if ((await page.viewportSize())!.width <= 460) expect(geometry.overflow).toBeGreaterThan(0);
  const first = bar.getByRole('button', { name: 'Фильтры', exact: true });
  await first.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
  await expect(ready).toBeFocused();
  await expect.poll(() => ready.evaluate(item => {
    const rail = item.parentElement!.getBoundingClientRect(), box = item.getBoundingClientRect();
    return box.left >= rail.left - 1 && box.right <= rail.right + 1;
  })).toBe(true);
  if (geometry.overflow > 1) expect(await bar.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await ready.press('Enter');
  await expect(ready).toHaveAttribute('aria-pressed', 'true');
  await ready.press('Enter');
  await expect(ready).toHaveAttribute('aria-pressed', 'false');
  await first.focus();
  await expect.poll(() => bar.evaluate(el=>el.scrollLeft)).toBeLessThanOrEqual(1);
  await expectNoHorizontalScroll(page);
  await bar.getByRole('button', { name: 'Фильтры', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  const head = panel.locator('.trh-fpage-head');
  await expect(head).toBeVisible();
  expect(await head.evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  expect(await panel.evaluate(node =>
    node.querySelector('.trh-fpage-head')!.getBoundingClientRect().bottom -
    node.querySelector('.trh-fpage-body')!.getBoundingClientRect().top,
  )).toBeLessThanOrEqual(1);
  const input = panel.getByLabel('До, ₽');
  await expect(input).toBeVisible();
  expect((await input.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await input.fill('1600');
  if (page.viewportSize()!.width >= 961) {
    await page.setViewportSize({ width: 1100, height: 520 });
    await expect(input).toBeInViewport();
  }
  const apply = panel.getByRole('button', { name: 'Применить', exact: true });
  await expect(apply).toBeInViewport({ ratio: 1 });
  if ((await page.viewportSize())!.height <= 620) expect((await panel.locator('.trh-fpage-foot').boundingBox())!.height).toBeLessThan(80);
  await apply.click();
  await expect(page).toHaveURL(/priceMax=1600/);
  await expectNoHorizontalScroll(page);
});

test('Каталог: пустая выдача не оставляет лишнюю видимую строку перед подсказкой', async ({ page }) => {
  await page.goto('/teachers/?priceMin=999999');
  const list = page.getByRole('region', { name: 'Преподаватели', exact: true });
  await expect(list.getByText('Репетиторы не найдены', { exact: true })).toBeVisible();
  await expect(page.locator('.trh-catalog-summary output')).toHaveText('0 репетиторов');
  expect((await page.locator('.trh-catalog-summary').boundingBox())!.height).toBeLessThanOrEqual(2);
  await list.getByRole('button', { name: 'Сбросить фильтры', exact: true }).press('Enter');
  await expect(page.getByRole('button', { name: 'Фильтры', exact: true })).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('Документы: оглавление передаёт фокус заголовку, шапка не перекрывает цель', async ({ page }) => {
  await page.goto('/legal/cookies/');
  const toc = page.getByRole('navigation', { name: 'Содержание документа' });
  await toc.getByRole('link').first().press('Enter');
  const title = page.getByRole('heading', { name: 'Яндекс Метрика и ваш выбор', exact: true });
  await expect(title).toBeFocused();
  const menu = page.locator('.trh-public-nav');
  const [heading, nav] = await Promise.all([title.boundingBox(), menu.boundingBox()]);
  if (nav) expect(heading!.y - nav.y - nav.height).toBeGreaterThanOrEqual(10);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Включить аналитику', exact: true })).toBeFocused();
});

test('Анкета: имя и расписание остаются на первом экране малой высоты', async ({ page }) => {
  await page.goto('/teachers/');
  await page.locator('a.tutor-card').filter({ hasText: 'Екатерина Морозова' }).click();
  const title = page.getByRole('heading', { name: 'Екатерина Морозова', exact: true, level: 1 });
  const portrait = page.locator('.trh-pf-photo');
  await expect(title).toBeInViewport();
  const size = (await page.viewportSize())!;
  if (size.height <= 540 && size.width <= 760) {
    expect((await portrait.boundingBox())!.height).toBeLessThanOrEqual(size.height * .34 + 1);
  }
  if (size.height <= 640 && size.width >= 761) {
    expect((await title.boundingBox())!.y - (await portrait.boundingBox())!.y).toBeLessThanOrEqual(14);
  }
  if (size.width <= 1080) {
    const jump = page.getByRole('button', { name: 'Расписание', exact: true });
    await expect(jump).toBeInViewport({ ratio: 1 });
    await jump.click();
    await expect(page.getByRole('region', { name: 'Расписание занятий' })).toBeFocused();
  }
  await expectNoHorizontalScroll(page);
});

test('Заявки: предмет доступен без перекрывающего меню, длинная цена переносится', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Используется изолированная локальная демобаза');
  await login(page, 'tutor');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const open = state.requests.find((item: { id: string }) => item.id === 'r-2');
    open.goal = 'Углублённая ' + 'подготовка'.repeat(12);
    open.budgetMin = 15000;
    open.budgetMax = 199999;
    open.description = 'Английский по вторникам.\n' + 'ОченьДлинныйТекст'.repeat(14);
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/requests/');
  const select = page.getByRole('combobox', { name: 'Предмет', exact: true });
  await expect(select).toHaveValue('');
  await expect(page.getByRole('article').filter({ hasText: 'Английский по вторникам' })).toBeVisible();
  await select.selectOption('Английский язык');
  const article = page.getByRole('article').filter({ hasText: 'Английский по вторникам' });
  const [head, budget] = await Promise.all([article.locator('h2').boundingBox(), article.locator('.trk-request-budget').boundingBox()]);
  if ((await page.locator('.p-request-feed').boundingBox())!.width < 460) expect(budget!.y).toBeGreaterThan(head!.y + head!.height);
  expect(await article.locator('.trk-request-text').evaluate(e => e.clientWidth >= e.scrollWidth - 1)).toBe(true);
  await select.selectOption('Подготовка к школе');
  await expect(page.getByText('Заявок по этому предмету нет')).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить фильтр', exact: true }).click();
  await expect(select).toBeFocused();
  await expect(select).toHaveValue('');
  await expectNoHorizontalScroll(page);
});

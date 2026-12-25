import { expect, test, type Locator } from '@playwright/test';
import { desktopScale } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

async function expectSearchAboveFold(search: Locator) {
  await expect(search).toBeFocused();
  await expect.poll(() => search.evaluate(el => {
    const top = document.querySelector('.trh-public-nav > header')!.getBoundingClientRect().bottom;
    const r = el.closest('form')!.getBoundingClientRect();
    return r.top >= top && r.bottom <= innerHeight;
  })).toBe(true);
}

test('каталог: предмет, специализация, имя, отзывы и цена помещаются без обрезки', async ({ page }) => {
  await page.goto('/teachers/');
  const cards = page.locator('.tutor-card--sketch');
  const rated = cards.filter({ hasText: 'Екатерина Морозова' });
  await expect(rated.locator('.rt')).toHaveText('5,0');
  await expect(rated.locator('.tutor-card-review-label')).toHaveText('1 отзыв');
  await expect(rated.locator('.tutor-card-review-label')).toBeVisible();
  await expect(rated.locator('.tutor-card-description')).toHaveText('разговорный английский, ОГЭ');
  await expect(cards.first().locator('.trh-price')).toHaveText(/₽\s*\/\s*час/);
  await page.evaluate(() => document.fonts.ready);
  const clipped = await cards.evaluateAll(nodes => nodes.flatMap(card => {
    const bounds = card.getBoundingClientRect();
    const parts = card.querySelectorAll<HTMLElement>('.tutor-card-subject-tag,.tutor-card-description,.trh-tutor-name,.trh-card-reviews,.tutor-card-review-label,.tutor-card-footer,.trh-price');
    return [...parts].filter(part => {
      // Desktop intentionally hides only the empty-review caption. Check all
      // visible labels, including review counts, against the card bounds.
      if (getComputedStyle(part).display === 'none') return false;
      const r = part.getBoundingClientRect();
      return r.left < bounds.left || r.right > bounds.right || r.bottom > bounds.bottom ||
        part.scrollWidth > part.clientWidth + 1 || part.scrollHeight > part.clientHeight + 1;
    }).map(part => part.textContent);
  }));
  expect(clipped).toEqual([]);
});

test('Tab открывает весь фильтр, возврат к поиску не уводит его под шапку', async ({ page }) => {
  await page.goto('/teachers/');
  await expect(page.getByRole('searchbox')).toBeEnabled();
  const bar = page.getByRole('region', { name: 'Фильтры каталога' });
  const intro = bar.getByRole('button', { name: 'Бесплатное знакомство' });
  await bar.getByRole('button', { name: 'Предмет' }).focus();
  await page.keyboard.press('Tab');
  await expect(intro).toBeFocused();
  await expect.poll(() => intro.evaluate(el => {
    const r = el.getBoundingClientRect();
    const host = el.parentElement!.getBoundingClientRect();
    return r.left >= host.left && r.right <= host.right + 1 && r.right <= innerWidth;
  })).toBe(true);
  const ready = bar.getByRole('button', { name: 'Готовы помочь сейчас' });
  // The touch target is at least 44px; the label can already wrap on phones.
  const readyBounds = await ready.boundingBox();
  expect(readyBounds!.height).toBeGreaterThanOrEqual(44);
  if (page.viewportSize()!.width >= 961) {
    expect(Math.abs(readyBounds!.height - 44 * await desktopScale(page))).toBeLessThan(0.1);
  }
  // Увеличенная подпись должна переноситься, не выталкивая зону фокуса за край ленты.
  await ready.evaluate(el => { el.style.maxWidth = '140px'; });
  await page.keyboard.press('Tab');
  await expect(ready).toBeFocused();
  await expect.poll(() => ready.evaluate(el => {
    const r = el.getBoundingClientRect();
    const host = el.parentElement!.getBoundingClientRect();
    return r.left >= host.left && r.right <= host.right + 1 && r.height > 44 &&
      el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
  })).toBe(true);
  await bar.getByRole('button', { name: 'Фильтры', exact: true }).focus();
  await page.evaluate(() => window.scrollTo({ top: 750, behavior: 'instant' }));
  await page.keyboard.press('Shift+Tab');
  const submit = page.getByRole('button', { name: 'Найти', exact: true });
  if (page.viewportSize()!.width > 760) {
    await expect(submit).toBeFocused();
    await page.keyboard.press('Shift+Tab');
  }
  await expectSearchAboveFold(page.getByRole('searchbox'));
});

test('Поиск: шапка на десктопе, текущий пункт «Репетиторы» на мобильном', async ({ page }) => {
  await page.goto('/teachers/');
  const search = page.getByRole('searchbox');
  await expect(search).toBeEnabled();
  await page.evaluate(() => window.scrollTo({ top: 750, behavior: 'instant' }));
  const jump = page.getByRole('button', { name: 'К поиску', exact: true });
  if (page.viewportSize()!.width <= 960) {
    const menu = page.getByRole('dialog', { name: 'Меню сайта' });
    await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'К поиску', exact: true })).toHaveCount(0);
    await menu.getByRole('link', { name: 'Репетиторы', exact: true }).click();
    await expect(menu).toHaveCount(0);
  } else {
    await expect(jump).toBeInViewport();
    await jump.press('Enter');
  }
  await expectSearchAboveFold(search);
});

test('«Найти» и Enter отправляют запрос; на телефоне поиск работает без отдельной кнопки', async ({ page }) => {
  await page.goto('/teachers/');
  const search = page.getByRole('searchbox');
  const query = 'Неизвестный';
  await search.fill('  ' + query);
  const submit = page.getByRole('button', { name: 'Найти', exact: true });
  if (page.viewportSize()!.width > 760) await submit.click();
  else {
    await expect(submit).toHaveCount(0);
    await search.press('Enter');
  }
  await expect(page.getByText('Репетиторы не найдены', { exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('query')).toBe(query);
  await search.fill('Анна');
  await search.press('Enter');
  await expect(page.locator('.tutor-card').first()).toContainText('Анна Соколова');
});

test('на телефоне рядом с «Написать» есть переход к календарю без выбора времени', async ({ page }) => {
  await page.goto('/teachers/ekaterina-morozova/');
  const jump = page.getByRole('button', { name: 'Расписание', exact: true });
  const contact = page.getByRole('button', { name: 'Написать', exact: true });
  await expect(contact).toBeInViewport({ ratio: 1 });
  if (page.viewportSize()!.width <= 1080) {
    await expect(jump).toBeInViewport({ ratio: 1 });
    await jump.click();
    await expect(page.getByRole('region', { name: 'Расписание занятий' })).toBeFocused();
    await expect(page.locator('.slot:not([disabled])').first()).toBeVisible();
    await expect(page.getByText('Свободное время', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.slot[aria-pressed=true]')).toHaveCount(0);
    await expect(page).toHaveURL(/teachers\/ekaterina-morozova\/$/);
  } else {
    await expect(jump).toHaveCount(0);
    await expect(page.getByText('Свободное время', { exact: true })).toBeInViewport();
  }
  await expect(page.getByRole('link', { name: 'Записаться на урок', exact: true })).toHaveCount(1);
});

test.describe('Пререндер каталога', () => {
  test.use({ javaScriptEnabled: false });

  test('до загрузки обработчиков нельзя потерять запрос или отправить HTML-форму', async ({ page }) => {
    await page.goto('/teachers/');
    test.skip(!await page.locator('#root[data-prerendered]').count(), 'Нужна сборка с пререндером');
    const form = page.locator('.trh-catalog-search form');
    // The form reserves the final layout height even without hydration.
    const width = page.viewportSize()!.width;
    const baseHeight = width >= 961 ? 64 : width > 760 ? 60 : 52;
    expect(Math.abs((await form.boundingBox())!.height - baseHeight * await desktopScale(page))).toBeLessThan(0.1);
    await expect(form.getByRole('searchbox')).toBeDisabled();
    const submits = form.locator('button[type=submit]');
    await expect(submits).toHaveCount(2);
    for (const submit of await submits.all()) await expect(submit).toBeDisabled();
  });
});

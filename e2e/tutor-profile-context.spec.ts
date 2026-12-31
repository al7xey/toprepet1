import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectProfileScheduleOpen, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Использует демо-анкеты');

for (const viewport of [
  { width: 1440, height: 900 }, { width: 1024, height: 768 },
  { width: 390, height: 844 }, { width: 320, height: 568 },
]) {
  test.describe(`Возврат и отзывы в анкете · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });

    test('из записи можно вернуться к тем же фильтрам и карточке', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размер окна задаёт сценарий');
      await login(page, 'student');
      await page.goto('/teachers/?subject=Химия&priceMax=2000&intro=1&sort=price_asc');
      const catalogueUrl = page.url();
      const card = page.locator('a.tc[data-tutor-id="mikhail-orlov"]');
      await expect(page.getByRole('region', { name: 'Преподаватели', exact: true })).toHaveAttribute('aria-busy', 'false');
      await card.press('Enter');
      await expect(page.getByRole('heading', { name: 'Михаил Орлов', level: 1 })).toBeVisible();
      await expectProfileScheduleOpen(page);
      const booking = page.locator('.trh-pf-booking');
      await booking.getByRole('link', { name: 'Записаться на урок', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Запись на урок' })).toBeVisible();
      const compact = page.locator('.trk-book-flow .tutor-card--compact');
      await expect(compact).toBeVisible();
      expect(new URL((await compact.getAttribute('href'))!, page.url()).searchParams.get('subject')).toBe('Химия');
      // Both links out of the form lead to the same profile/subject.
      await expect(page.getByRole('link', { name: 'К анкете', exact: true })).toHaveAttribute('href', (await compact.getAttribute('href'))!);
      await page.getByRole('link', { name: 'К анкете', exact: true }).press('Enter');
      await expect(page.getByRole('heading', { name: 'Михаил Орлов', level: 1 })).toBeVisible();
      expect(new URL(page.url()).searchParams.get('subject')).toBe('Химия');
      const back = viewport.width <= 760
        ? page.getByRole('button', { name: 'Назад', exact: true })
        : page.getByRole('link', { name: 'Все преподаватели', exact: true });
      await back.press('Enter');
      await expect(page).toHaveURL(catalogueUrl);
      await expect(card).toBeFocused();
      await expect(card).toBeInViewport();
      await expect(page.locator('.trh-applied-filter')).toHaveCount(3);
      await expectNoHorizontalScroll(page);
    });

    test('рейтинг ведёт клавиатурой к опубликованным отзывам, без перекрытия шапкой', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размер окна задаёт сценарий');
      await page.goto('/teachers/ekaterina-morozova/');
      const rating = page.getByRole('button', { name: 'Отзывы: 5,0 из 5, 1 отзыв', exact: true });
      await expect(rating.getByText('5,0 из 5', { exact: true })).toBeVisible();
      await expect(rating.getByText('1 отзыв', { exact: true })).toBeVisible();
      await expect(rating.locator('svg')).toHaveCount(0);
      await expect(rating).toBeInViewport();
      const target = page.getByRole('region', { name: 'Отзывы', exact: true });
      const link = await rating.getAttribute('aria-controls');
      await expect(target).toHaveAttribute('id', link!);
      await expect(rating).toHaveCSS('min-block-size', '44px');
      await rating.press('Enter');
      await expect(target).toBeFocused();
      await expect(target).toBeInViewport();
      await expect(target.getByRole('heading', { name: 'Отзывы' })).toBeInViewport();
      await expect(target.locator('.pf-reviews li')).toHaveCount(1);
      const boundary = await target.evaluate((el) => {
        const nav = document.querySelector('.trh-public-nav')?.getBoundingClientRect();
        return el.getBoundingClientRect().top + 1 >= Math.max(0, nav?.bottom ?? 0);
      });
      expect(boundary).toBe(true);
      await expectNoHorizontalScroll(page);
    });
  });
}

test('абзацы в описании читаемы, пустой рейтинг не рисуется', async ({ page }) => {
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const tutor = state.tutors.find(({ id }: { id: string }) => id === 'mikhail-orlov');
    tutor.intro = 'Объясняю логику реакций.\n\nТренируем задания экзамена.';
    tutor.approach = 'Подбираем удобное время.\nГотовим свой план.';
    tutor.rating = null;
    tutor.reviewsCount = 0;
    state.reviews = state.reviews.filter(({ tutorId }: { tutorId: string }) => tutorId !== tutor.id);
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/teachers/mikhail-orlov/');
  await expect(page.locator('.trh-pf-intro')).toHaveText(/Объясняю логику реакций/);
  await expect(page.locator('.trh-pf-intro')).toHaveCSS('white-space', 'pre-line');
  await expect(page.locator('.trh-pf-text')).toHaveCSS('white-space', 'pre-line');
  await expect(page.getByRole('button', { name: /^Отзывы:/ })).toHaveCount(0);
  await expect(page.getByText('Пока нет отзывов', { exact: true })).toBeVisible();
});

test('при ошибке оптимизированного портрета анкета пробует исходный файл', async ({ page }) => {
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const tutor = state.tutors.find(({ id }: { id: string }) => id === 'ekaterina-morozova');
    tutor.photo = '/test-original-portrait.svg';
    tutor.photoSrcSet = '/test-optimized-portrait.webp 1x';
    localStorage.setItem(key, JSON.stringify(state));
  });
  let failedOptimized = false;
  await page.route('**/test-optimized-portrait.webp', (route) => {
    failedOptimized = true;
    return route.fulfill({ status: 404 });
  });
  let failOriginal = false;
  await page.route('**/test-original-portrait.svg', (route) => route.fulfill(failOriginal
    ? { status: 404 }
    : { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="375"><rect width="300" height="375" fill="#b9bcc3"/></svg>' }));
  await page.goto('/teachers/ekaterina-morozova/');
  const portrait = page.locator('.trh-pf-photo');
  const img = portrait.getByRole('img', { name: 'Фото: Екатерина Морозова' });
  // WebKit can report the mobile layout width for a fallback SVG.
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => ({
    source: new URL(el.currentSrc || el.src).pathname,
    decoded: el.naturalWidth > 0,
  }))).toEqual({ source: '/test-original-portrait.svg', decoded: true });
  await expect.poll(() => failedOptimized).toBe(true);
  await expect(img).not.toHaveAttribute('srcset');

  failOriginal = true;
  await page.reload();
  await expect(portrait.locator(':scope > .i')).toBeVisible();
  await expect(img).toHaveCount(0);
  await expect(portrait.getByRole('button', { name: 'Поделиться' }).or(page.locator('.trh-pf-backwrap').getByRole('button', { name: 'Поделиться' })).filter({ visible: true })).toBeVisible();
});

test('вход при записи сохраняет обратный путь в отфильтрованный каталог', async ({ page }) => {
  await page.goto('/teachers/?subject=Химия&priceMax=2000&intro=1&sort=price_asc');
  const catalogueUrl = page.url();
  const card = page.locator('a.tc[data-tutor-id="mikhail-orlov"]');
  await card.press('Enter');
  await expectProfileScheduleOpen(page);
  await page.locator('.trh-pf-booking').getByRole('link', { name: 'Записаться на урок', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Запись на урок' })).toBeVisible();
  await page.getByRole('link', { name: 'К анкете', exact: true }).press('Enter');
  if ((page.viewportSize()?.width ?? 1440) <= 760) {
    await page.getByRole('button', { name: 'Назад', exact: true }).press('Enter');
  } else {
    await page.getByRole('link', { name: 'Все преподаватели', exact: true }).press('Enter');
  }
  await expect(page).toHaveURL(catalogueUrl);
  await expect(card).toBeFocused();
});

test('действия на фото имеют читаемую подложку даже на тёмном портрете', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/teachers/ekaterina-morozova/');
  const portrait = page.locator('.trh-pf-photo');
  const share = portrait.getByRole('button', { name: 'Поделиться', exact: true });
  const back = portrait.getByRole('button', { name: 'Назад', exact: true });
  for (const action of [share, back]) {
    await expect(action).toBeVisible();
    // A black photo is the worst background for the dark icon. Check the
    // rendered material's contrast, not the opacity of a superseded design.
    const contrast = await action.evaluate(button => {
      const css = getComputedStyle(button);
      const rgba = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
      const luminance = (rgb: number[]) => rgb.slice(0, 3).reduce((sum, channel, i) => {
        const c = channel / 255;
        return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      }, 0);
      const bg = rgba(css.backgroundColor), alpha = bg[3] ?? 1;
      const under = luminance(bg.slice(0, 3).map(channel => channel * alpha));
      return (under + 0.05) / (luminance(rgba(css.color)) + 0.05);
    });
    expect(contrast, 'Иконка различима даже на черном участке портрета').toBeGreaterThanOrEqual(3);
    await expect(action).toHaveCSS('color', 'rgb(36, 37, 44)');
  }
  await page.keyboard.press('Tab');
  await share.focus();
  await expect(share).toHaveCSS('outline-width', '2px');
});

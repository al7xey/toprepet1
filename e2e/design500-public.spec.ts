import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const width of [320, 390, 1440]) {
  test(`публичные страницы: выбор, цена и помощь при ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'явные размеры экрана');
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const home = page.getByRole('region', { name: /Найдите своего/ });
    const search = home.getByRole('search').getByRole('button', { name: 'Найти репетитора' });
    const paths = home.getByRole('navigation', { name: 'Помощь с учёбой' });
    const learn = paths.getByRole('link', { name: /^Разборы заданий/ });
    const request = paths.getByRole('link', { name: /^Создать заявку/ });
    await expect(learn).toHaveAttribute('href', '/learn');
    await expect(request).toHaveAttribute('href', '/me/requests/new');
    await expect(paths.getByRole('link', { name: /^Спросить ИИ/ })).toHaveAttribute('href', '/assistant');
    for (const action of [search, request]) await expect(action).toBeInViewport({ ratio: 1 });
    // The short 320×568 viewport doesn't fit all three paths at once.
    await expect(learn).toBeInViewport({ ratio: width === 320 ? 0.1 : 1 });
    await learn.focus();
    await expect(learn).toBeFocused();
    await expect(learn).toBeInViewport({ ratio: 0.99 });
    await expectNoHorizontalScroll(page);

    await page.goto('/for-repetitor/', { waitUntil: 'networkidle' });
    const hero = page.getByRole('region', { name: 'Разместите анкету репетитора' });
    await expect(hero.getByRole('link', { name: 'Создать анкету' })).toHaveAttribute('href', '/signup?role=tutor');
    await expect(hero).toContainText('Размещение бесплатно');
    await expect(hero).toContainText('без комиссии');
    await expect(page.locator('main')).not.toContainText('Записи подтверждаете сами');
    const slider = page.getByRole('slider', { name: 'Цена занятия' });
    await expect(slider).toBeInViewport();
    for (const [key, value] of [['Home', '500'], ['ArrowRight', '600'], ['End', '5000']]) {
      await slider.press(key);
      await expect(slider).toHaveValue(value);
      expect((await page.locator('.trk-calc-total b').innerText()).replace(/\s/g, '')).toEqual(value + '₽');
      await expect(page.locator('.trk-calc-row', { hasText: 'Комиссия' })).toContainText('0 ₽');
    }
    await expectNoHorizontalScroll(page);

    await page.goto('/help/', { waitUntil: 'networkidle' });
    const question = page.locator('.faq summary').first();
    await question.press('Enter');
    await expect(question).toBeFocused();
    await expect(page.locator('.faq details[open] p')).toBeVisible();
    await question.press('Space');
    await expect(page.locator('.faq details[open]')).toHaveCount(0);
    await expectNoHorizontalScroll(page);

    await page.goto('/legal/payment-refund/#cancel', { waitUntil: 'networkidle' });
    const heading = page.locator('#cancel h2');
    await expect(heading).toBeInViewport();
    expect((await heading.boundingBox())!.y).toBeGreaterThan(55);
    await expectNoHorizontalScroll(page);
    for (const [path, title, back] of [
      ['/legal/missing/', 'Документ не найден', '/legal/'],
      ['/blog/rubrics/missing/', 'Рубрика не найдена', '/blog/'],
      ['/blog/articles/missing/', 'Статья не найдена', '/blog/'],
    ]) {
      await page.goto(path);
      await expect(page.locator('main h1')).toHaveText(title);
      await expect(page.locator('main a').first()).toHaveAttribute('href', back);
      await expectNoHorizontalScroll(page);
    }
  });
}

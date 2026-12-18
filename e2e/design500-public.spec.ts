import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const width of [320, 390, 1440]) {
  test(`публичные страницы: выбор, цена и помощь при ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'явные размеры экрана');
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const hero = page.locator('.trh-hero');
    const actions = hero.locator('.p-home-paths .btn');
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Разборы задач и репетиторы');
    await expect(actions).toHaveText(['Найти репетитора', 'Создать заявку']);
    const learn = hero.getByRole('link', { name: 'Разобраться с заданием' });
    await expect(learn).toHaveAttribute('href', '/learn');
    await expect(learn).toBeInViewport({ ratio: 1 });
    await expect(actions.nth(1)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.p-home-assistant')).toContainText('лимит запросов');
    await expect(page.locator('.p-home-trust a')).toHaveAttribute('href', '/help');
    await expectNoHorizontalScroll(page);

    await page.goto('/for-repetitor/', { waitUntil: 'networkidle' });
    await expect(hero.getByRole('link', { name: 'Создать анкету' })).toHaveAttribute('href', '/signup?role=tutor');
    await expect(hero).toContainText('карта не нужна');
    await expect(page.locator('main')).not.toContainText('Записи подтверждаете сами');
    await hero.getByRole('button', { name: 'Цена и условия' }).click();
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

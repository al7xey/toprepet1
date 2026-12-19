import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const width of [320, 390, 1440]) {
  test(`публичные страницы: выбор, цена и помощь при ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'явные размеры экрана');
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const hero = page.getByRole('region', { name: 'Найдите своего репетитора' });
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText(/Найдите своего\s+репетитора/);
    const search = hero.getByRole('searchbox', { name: 'Предмет или имя репетитора' });
    await expect(search).toBeInViewport({ ratio: 1 });
    await expect(hero.getByRole('button', { name: 'Найти репетитора' })).toBeVisible();
    const actions = hero.getByRole('navigation', { name: 'Помощь с учёбой' });
    await expect(actions.getByRole('link', { name: /Создать заявку/ })).toHaveAttribute('href', '/me/requests/new');
    await expect(actions.getByRole('link', { name: /ИИ-помощник/ })).toHaveAttribute('href', '/assistant');
    const learn = actions.getByRole('link', { name: /Разборы заданий/ });
    await expect(learn).toHaveAttribute('href', '/learn');
    await expectNoHorizontalScroll(page);
    await learn.click();
    await expect(page).toHaveURL(/\/learn\/?$/);

    await page.goto('/for-repetitor/', { waitUntil: 'networkidle' });
    const tutorsPage = page.getByRole('main');
    await expect(tutorsPage.getByRole('heading', { level: 1 })).toHaveText('Разместите анкету репетитора');
    const signup = tutorsPage.getByRole('link', { name: 'Создать анкету', exact: true }).first();
    await expect(signup).toHaveAttribute('href', '/signup?role=tutor');
    await expect(signup).toBeInViewport({ ratio: 1 });
    await expect(tutorsPage.getByText(/Размещение бесплатно.*без комиссии/)).toBeVisible();
    await expect(tutorsPage.getByRole('heading', { name: 'Назначьте цену и расписание' })).toBeVisible();
    await expect(tutorsPage.getByRole('link', { name: 'Все анкеты' })).toHaveAttribute('href', '/teachers');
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

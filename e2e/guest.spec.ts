import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, isPhone } from './helpers';

test.describe('гость', () => {
  test('мобильное меню: Escape закрывает панель и возвращает фокус', async ({ page }) => {
    test.skip(!isPhone(page), 'только телефон');
    await page.goto('/teachers/');
    const trigger = page.getByRole('button', { name: 'Открыть меню', exact: true });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const panel = page.locator('#public-menu .trh-menu');
    await expect(panel).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть меню' })).toBeFocused();
    await expect(page.locator('.trh-public-nav .trh-burger')).toHaveAttribute('aria-expanded', 'true');
    const rect = await panel.boundingBox();
    expect(rect!.height).toBeLessThan(page.viewportSize()!.height);
    await page.keyboard.press('Tab');
    await expect(panel.getByRole('link', { name: 'Главная', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await page.locator('footer').scrollIntoViewIfNeeded();
    await trigger.click();
    const header = await page.locator('.trh-public-nav > header').boundingBox();
    const openPanel = await panel.boundingBox();
    expect(openPanel!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
    await panel.getByRole('link', { name: 'Разборы', exact: true }).click();
    await expect(page).toHaveURL(/\/learn\/?$/);
    await expect(panel).toHaveCount(0);
  });

  test('шапка: одна кнопка «Войти», регистрация доступна только через вход', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header a', { hasText: 'Войти' })).toHaveCount(1);
    await expect(page.locator('header a', { hasText: 'Регистрация' })).toHaveCount(0);
    if (isPhone(page)) {
      await page.getByRole('button', { name: 'Открыть меню' }).click();
      const menu = page.getByRole('dialog', { name: 'Меню сайта' });
      await expect(menu.getByRole('link', { name: 'Регистрация' })).toHaveCount(0);
      await menu.getByRole('link', { name: 'Войти', exact: true }).click();
      await page.getByRole('link', { name: 'Зарегистрироваться', exact: true }).click();
      await expect(page).toHaveURL(/\/signup/);
    }
  });

  test('каталог → анкета → запись на знакомство ведёт на вход и обратно', async ({ page }) => {
    await page.goto('/teachers/');
    await page.locator('a.tc').first().click();
    await expect(page).toHaveURL(/\/teachers\/[^/]+\/?$/);
    await page.locator('.slot:not([disabled])').first().click();
    await page.getByRole('link', { name: 'Записаться' }).first().click();
    await expect(page).toHaveURL(/\/login/);
    await page.locator('input[type=email]').fill('olga@mail.ru');
    await page.locator('input[type=password]').fill('demo');
    await page.locator('main button[type=submit]').click();
    await expect(page).toHaveURL(/\/book\//);
  });

  test('гость заполняет заявку до входа, правит после входа и видит её в архиве', async ({ page }) => {
    await page.goto('/');
    // гость сначала видит форму, вход нужен только перед публикацией
    await page.getByRole('navigation', { name: 'Помощь с учёбой' }).getByRole('link', { name: /^Создать заявку/ }).click();
    await expect(page).toHaveURL(/\/me\/requests\/new/);
    await page.getByRole('button', { name: 'Математика', exact: true }).click();
    await page.getByRole('button', { name: '5–9 класс', exact: true }).click();
    await page.getByRole('button', { name: 'Домашние задания' }).click();
    await page.getByRole('button', { name: 'Дальше' }).click();
    await page.getByRole('button', { name: 'Будни вечером' }).click();
    await page.getByLabel('Описание задачи').fill('Дроби и уравнения');
    await page.locator('.p-request-wizard').getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(new URL(page.url()).searchParams.get('next')).toBe('/me/requests/new?step=2');
    await page.locator('input[type=email]').fill('olga@mail.ru');
    await page.locator('input[type=password]').fill('demo');
    await page.locator('main button[type=submit]').click();
    await expect(page).toHaveURL(/\/me\/requests\/new/);
    await expect(page.getByLabel('Описание задачи')).toHaveValue('Дроби и уравнения');
    // После возврата из входа можно изменить первый шаг, не потеряв черновик.
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Математика', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const level = page.getByRole('button', { name: '10–11 класс', exact: true });
    await level.click();
    await expect(level).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(level).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Дальше' }).click();
    await expect(page.getByLabel('Описание задачи')).toHaveValue('Дроби и уравнения');
    await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
    await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
    await expect(page.getByRole('article').getByText('10–11 класс')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('toprepet-request-draft'))).toBeNull();
    await page.getByRole('button', { name: 'Снять с публикации' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Снять', exact: true }).click();
    await expect(page.getByText('Закрыта', { exact: true })).toBeVisible();
    // Загружаем архив заново без состояния React. Второй reload после pushState
    // в одной вкладке аварийно завершает WebKit 2215 (docs/design-qa-matrix.md).
    const archive = await page.context().newPage();
    await archive.goto(page.url());
    await expect(archive.getByText('Откликов не было')).toBeVisible();
    await expect(archive.getByText('Откликов пока нет')).toHaveCount(0);
    await archive.close();
  });

  test('/requests ведёт на вход с возвратом в ленту', async ({ page }) => {
    await page.goto('/requests');
    await expect(page).toHaveURL(/\/login/);
    expect(new URL(page.url()).searchParams.get('next')).toBe('/requests');
  });

  test('поиск: под полем две кнопки с иконками и быстрые фильтры', async ({ page }) => {
    await page.goto('/teachers/');
    await expect(page.locator('.trh-tools .chipf.ico')).toHaveCount(2);
    await expect(page.getByText('Найдено')).toHaveCount(0);
    const before = await page.locator('a.tc').count();
    await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
    await page.getByRole('dialog', { name: 'Фильтры' }).getByRole('button', { name: 'Английский язык', exact: true }).click();
    await page.getByRole('button', { name: 'Применить' }).click();
    await expect.poll(() => page.locator('a.tc').count()).toBeLessThan(before);
  });

  test('старые адреса ведут на новые страницы', async ({ page }) => {
    for (const [from, to] of [['/lessons', '/teachers'], ['/contact', '/help'], ['/free-intro', '/teachers?intro=1'], ['/for-tutors', '/for-repetitor'], ['/teacher/anna-sokolova', '/teachers/anna-sokolova']]) {
      await page.goto(from);
      await expect(page).toHaveURL(new RegExp(`${to.replace('?', '\\?')}/?$`));
    }
  });

  test('несуществующая страница: 404 без горизонтальной прокрутки', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { level: 1, name: 'Страница не найдена' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test('документы открываются и не содержат убранных формулировок', async ({ page }) => {
    await page.goto('/legal/');
    for (const link of await page.locator('.trk-legal-list a').all()) await expect(link).toBeVisible();
    for (const slug of ['payment-refund', 'terms', 'tutor-terms', 'cookies']) {
      await page.goto(`/legal/${slug}/`);
      await expect(page.locator('h1')).toHaveCount(1);
      const text = await page.locator('main').innerText();
      expect(text).not.toMatch(/менеджер|промокод|20 минут/i);
    }
  });
});

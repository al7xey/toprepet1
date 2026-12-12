import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, isPhone, logout } from './helpers';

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
    await expect(panel.getByRole('link', { name: 'Репетиторы', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await page.locator('footer').scrollIntoViewIfNeeded();
    await trigger.click();
    const header = await page.locator('.trh-public-nav > header').boundingBox();
    const openPanel = await panel.boundingBox();
    expect(openPanel!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
    await panel.getByRole('link', { name: 'Помощь', exact: true }).click();
    await expect(page).toHaveURL(/\/help\/?$/);
    await expect(panel).toHaveCount(0);
  });

  test('шапка: одна кнопка «Войти», регистрация есть в меню телефона', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header a', { hasText: 'Войти' })).toHaveCount(1);
    await expect(page.locator('header a', { hasText: 'Регистрация' })).toHaveCount(0);
    if (isPhone(page)) {
      await page.getByRole('button', { name: 'Открыть меню' }).click();
      await page.getByRole('link', { name: /Регистрация/ }).click();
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

  test('гость заполняет заявку до входа, введённое сохраняется; /requests ведёт на вход', async ({ page }) => {
    await page.goto('/');
    // гость сначала видит форму, вход нужен только перед публикацией
    await page.locator('.p-home-request').getByRole('link', { name: 'Создать заявку' }).click();
    await expect(page).toHaveURL(/\/me\/requests\/new/);
    await page.getByRole('button', { name: 'Математика', exact: true }).click();
    await page.getByRole('button', { name: '5–9 класс', exact: true }).click();
    await page.getByRole('button', { name: 'Домашние задания' }).click();
    await page.getByRole('button', { name: 'Дальше' }).click();
    await page.getByRole('button', { name: 'Будни вечером' }).click();
    await page.getByLabel('Описание задачи').fill('Дроби и уравнения');
    await page.getByRole('button', { name: 'Войти и опубликовать' }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(new URL(page.url()).searchParams.get('next')).toBe('/me/requests/new');
    await page.locator('input[type=email]').fill('olga@mail.ru');
    await page.locator('input[type=password]').fill('demo');
    await page.locator('main button[type=submit]').click();
    await expect(page).toHaveURL(/\/me\/requests\/new/);
    await expect(page.getByLabel('Описание задачи')).toHaveValue('Дроби и уравнения');
    await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
    await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
    await logout(page);
    await page.goto('/requests');
    await expect(page).toHaveURL(/\/login/);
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

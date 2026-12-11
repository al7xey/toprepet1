import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test('каталог → написать без заявки и без слота → репетитор видит сообщение', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/teachers');
  await page.getByRole('searchbox').fill('Морозова');
  await page.getByRole('searchbox').press('Enter');
  await page.locator('a.tc[href$="/ekaterina-morozova/"]').click();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Написать', exact: true }).click();
  await expect(page.getByLabel('Сообщение', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const text = 'Подскажите, готовите к устной части ОГЭ?';
  await page.getByLabel('Сообщение', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
  await page.context().clearCookies();
  await logout(page);
  await login(page, 'tutor');
  await page.goto('/tutor/chats');
  await page.locator('.tg-row').filter({ hasText: text }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
});

test('заявка ученика → отклик репетитора → принять и написать без записи', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/');
  await page.locator('.p-home-request').getByRole('link', { name: 'Создать заявку' }).click();
  await page.getByRole('button', { name: 'Английский язык', exact: true }).click();
  await page.getByRole('button', { name: '5–9 класс', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовка к ОГЭ или ЕГЭ' }).click();
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('button', { name: 'Будни вечером' }).click();
  await page.getByLabel('Описание задачи').fill('Нужна подготовка к ОГЭ: разобрать темы, которые не получаются, и решать варианты.');
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  // The confirmation overlay precedes navigation. Wait for the loaded detail, not just a URL change.
  await expect(page.getByRole('heading', { name: 'Ваша заявка', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
  const requestUrl = page.url();
  await expect(page.getByText('Откликов пока нет')).toBeVisible();
  await page.context().clearCookies();
  await logout(page);

  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  // нужная карточка — ближайший предок текста заявки, в котором есть кнопка отклика
  await page.getByText('решать варианты').locator('xpath=ancestor::*[.//button[normalize-space()="Откликнуться"]][1]').getByRole('button', { name: 'Откликнуться' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Ваша цена за урок, ₽').fill('1700');
  await dialog.getByLabel('Сообщение ученику').fill('Здравствуйте! Подготовлю к ОГЭ по шагам, начнём с диагностики.');
  // несколько окошек подряд: выбранные подсвечиваются все
  await dialog.locator('.slot:not([disabled])').nth(0).click();
  await dialog.locator('.slot:not([disabled])').nth(1).click();
  await expect(dialog.locator('.slot.sel')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.context().clearCookies();
  await logout(page);

  await login(page, 'student');
  await page.goto(requestUrl);
  await expect(page.getByText('Подготовлю к ОГЭ по шагам')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expect(page.locator('a[href^="/book/"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Принять и написать' }).click();
  await expect(page.getByLabel('Сообщение', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const chatUrl = page.url();
  const text = 'Расскажите, как проходит диагностика?';
  await page.getByLabel('Сообщение', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
  await page.goto(requestUrl);
  await expect(page.getByText('Отклик принят', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Открыть чат' }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(chatUrl);
});

test('заявка со своим предметом видна репетитору, а несколько предметов выбираются сразу', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/requests/new');
  const physics = page.getByRole('button', { name: 'Физика', exact: true });
  await physics.click();
  await expect(physics).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Другой предмет', exact: true }).click();
  await page.getByLabel('Какой предмет').fill('Шахматы');
  await page.getByRole('button', { name: 'Студент', exact: true }).click();
  await page.getByRole('button', { name: 'Домашние задания' }).click();
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('button', { name: 'Выходные' }).click();
  await page.getByLabel('До, ₽').fill('900');
  await page.getByLabel('Описание задачи').fill('Хочу научиться играть');
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  // The confirmation overlay precedes navigation. Wait for the loaded detail, not just a URL change.
  await expect(page.getByRole('heading', { name: 'Ваша заявка', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
  await expect(page.getByText('Физика, Шахматы').first()).toBeVisible();
  await expect(page.getByText('до 900 ₽').first()).toBeVisible();
  await page.context().clearCookies();
  await logout(page);

  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  await expect(page.getByText('Хочу научиться играть')).toBeVisible();
  await expect(page.getByText('Физика, Шахматы').first()).toBeVisible();
});

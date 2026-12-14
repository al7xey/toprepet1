import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const bio = 'Объясняю материал на примерах, а в конце занятия даю небольшое задание. '.repeat(60).slice(0, 3999).trimEnd().padEnd(3999, '.') + '📚';

async function expectLimit(field: Locator, limit: number, draft: string) {
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(`Не больше ${limit} символов`);
  await expect(field).toHaveValue(draft);
}

test('анкета: слишком длинные имя и описание можно поправить без обрезки', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  const name = page.getByLabel('Имя', { exact: true });
  const about = page.getByLabel('О себе', { exact: true });
  const original = await name.inputValue();
  const longName = 'Александра '.repeat(11).trim() + 'а';
  await name.fill(longName);
  await about.fill(bio + '!');
  await next.press('Enter');
  await expectLimit(name, 120, longName);
  await name.fill(original);
  await next.press('Enter');
  await expectLimit(about, 4000, bio + '!');
  await expectNoHorizontalScroll(page);
  await about.fill(bio);
  await next.press('Enter');
  await expect(page.getByRole('heading', { name: 'Что и как вы преподаёте' })).toBeFocused();
  await page.goBack();
  await page.reload();
  await expect(about).toHaveValue(bio);
  await expect(name).toHaveValue(original);
  await expectNoHorizontalScroll(page);
});

test('анкета: ограничения для подхода и достижений не дают сохранить неверный шаг', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=2');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  const level = page.getByRole('button', { name: '5–9 класс', exact: true });
  if (await level.getAttribute('aria-pressed') !== 'true') await level.click();
  await page.getByLabel('Опыт преподавания').selectOption({ label: '3–5 лет' });
  await page.getByRole('button', { name: 'Добавить достижение' }).click();
  const approach = page.getByLabel('Подход к занятиям');
  const title = page.getByLabel('Название', { exact: true }).last();
  const text = page.getByLabel('Пояснение', { exact: true }).last();
  const validTitle = 'Д'.repeat(200);
  const validText = 'А'.repeat(1000);
  await approach.fill(bio + '!');
  await title.fill(validTitle + '!');
  await text.fill(validText + '!');
  for (const [field, value, limit] of [[approach, bio, 4000], [title, validTitle, 200], [text, validText, 1000]] as const) {
    await next.press('Enter');
    await expectLimit(field, limit, value + '!');
    await expectNoHorizontalScroll(page);
    await field.fill(value);
  }
  await next.press('Enter');
  await expect(page.getByRole('heading', { name: 'Сколько стоят занятия' })).toBeFocused();
  await page.goBack();
  await page.reload();
  await expect(approach).toHaveValue(bio);
  await expect(title).toHaveValue(validTitle);
  await expect(text).toHaveValue(validText);
  await expectNoHorizontalScroll(page);
});

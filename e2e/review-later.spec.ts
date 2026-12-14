import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('отзыв: после «Позже» можно закончить текст и отправить выбранную оценку', async ({
  page,
}) => {
  await login(page, 'student');
  await page.goto('/me/lessons/l-4');
  const open = page.getByRole('link', { name: 'Оставить отзыв' });
  await open.click();
  const submit = page.getByRole('button', { name: 'Отправить отзыв' });
  const field = page.locator('textarea');
  const draft = 'Помогли понять';
  await page.locator('.trk-rating-star').nth(3).click();
  await field.fill(draft);
  await submit.click();
  await expect(page.getByText('Напишите хотя бы 20 символов')).toBeVisible();
  await page.getByRole('link', { name: 'Позже' }).click();
  await open.click();
  await expect(field).toBeVisible();
  await expect(page.getByText('Напишите хотя бы 20 символов')).toHaveCount(0);
  await expect(field).toHaveValue(draft);
  await expect(page.getByRole('radio').nth(3)).toBeChecked();
  await field.fill(draft + ' сложное правило и разобрали примеры.');
  await submit.click();
  await expect(page.getByText('Спасибо за отзыв')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Спасибо за отзыв')).toBeVisible();
});

test('отзыв: у двух уроков одного репетитора разные черновики', async ({
  page,
}) => {
  await login(page, 'student');
  await page.goto('/me/lessons/l-4/review');
  const field = page.locator('textarea');
  const later = page.getByRole('link', { name: 'Позже' });
  const switchLesson = async (id: string) => {
    await later.click();
    await page
      .getByRole('main')
      .getByRole('link', { name: 'Мои уроки', exact: true })
      .click();
    await expect(page.getByRole('tab', { name: 'Прошедшие' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page
      .locator('.trk-lesson-link[href="/me/lessons/' + id + '"]')
      .click();
    await page.getByRole('link', { name: 'Оставить отзыв' }).click();
  };
  await field.fill('Первый текст');
  await page.locator('.trk-rating-star').nth(4).click();
  await switchLesson('l-5');
  await expect(field).toHaveValue('');
  await expect(page.locator('.trk-rating-star.on')).toHaveCount(0);
  await field.fill('Другой текст');
  await switchLesson('l-4');
  await expect(field).toHaveValue('Первый текст');
  await expect(page.getByRole('radio').nth(4)).toBeChecked();
  await page.reload();
  await expect(field).toHaveValue('');
  await expect(page.locator('.trk-rating-star.on')).toHaveCount(0);
});

import { expect, test } from '@playwright/test';

test('гость с главной решает три задачи по информатике и получает разбор ошибок', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Разборы заданий/ }).first().click();
  await page.getByLabel('Предмет', { exact: true }).selectOption('Информатика');
  await page.getByRole('link', { name: 'Остаток от деления', exact: true }).click();
  const article = page.getByRole('article');
  await expect(article).toContainText('Три полных стола');
  await expect(article).not.toContainText(/демо|не проверен преподавателем/i);
  await expect(article).not.toContainText('Автор:');
  const groups = page.getByRole('group');
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  await expect(groups).toHaveCount(3);
  await groups.nth(0).getByText('4', { exact: true }).click();
  await groups.nth(1).getByText('n % 7 == 0', { exact: true }).click();
  await expect(check).toBeDisabled();
  await groups.nth(2).getByText('1', { exact: true }).click();
  await check.click();
  await expect(page.getByText('Верных ответов: 2 из 3')).toBeVisible();
  await expect(page.getByText(/Правильный ответ: 3\./)).toBeVisible();
  await expect(page.getByText(/^Верно!/)).toHaveCount(2);
  await page.getByRole('button', { name: 'Пройти ещё раз' }).click();
  await expect(page.locator('input:checked')).toHaveCount(0);
  await expect(check).toBeDisabled();
});

test('четыре тематических теста доступны из библиотеки и проверяют предметные ответы', async ({ page }) => {
  const cases = [
    { subject: 'Математика', title: 'Пропорции в рецепте', answers: ['480 г', '300 мл', 'На 2/3'] },
    { subject: 'Информатика', title: 'Объём растрового изображения', answers: ['1 000', '3 бита', '128'] },
    { subject: 'Физика', title: 'Перевод скорости: км/ч и м/с', answers: ['20 м/с', '28,8 км/ч', '60 м'] },
    { subject: 'Английский язык', title: 'Present Continuous: действие сейчас', answers: ['are', 'Are you listening to me?', 'The cat is not sleeping now.'] },
  ];
  await page.goto('/');
  await page.getByRole('link', { name: /Разборы заданий/ }).first().click();
  for (const { subject, title, answers } of cases) {
    await page.getByLabel('Предмет', { exact: true }).selectOption(subject);
    await page.getByRole('link', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    for (const [index, answer] of answers.entries()) {
      await page.getByRole('group').nth(index).getByText(answer, { exact: true }).click();
    }
    await page.getByRole('button', { name: 'Проверить', exact: true }).click();
    await expect(page.getByText('Верных ответов: 3 из 3')).toBeVisible();
    await expect(page.getByText(/^Верно!/)).toHaveCount(3);
    await page.getByRole('link', { name: 'Все темы', exact: true }).click();
  }
});

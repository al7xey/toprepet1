import { expect, test } from '@playwright/test';
import { login } from './helpers';
import { correctChoices, fillQuiz, percentages, quizSkip, quizReview, quizSubmit, scoreText } from './study-answers';

test('гость: выбор темы, проверка, повтор, прямая ссылка, каталог', async ({
  page,
}) => {
  await page.route('**/assistant/**', (route) => route.abort());
  await page.goto('/learn/');
  await page.getByLabel('Предмет', { exact: true }).selectOption('Математика');
  await page.getByRole('link', { name: 'Проценты от числа' }).click();
  await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Проценты от числа' }),
  ).toBeVisible();
  const { quiz } = percentages;
  const answers = correctChoices(quiz);
  const incorrect = quiz[0].options.indexOf('130');
  expect(incorrect).toBeGreaterThanOrEqual(0);
  expect(incorrect).not.toBe(answers[0]);
  const check = quizSubmit(page);
  await expect(quizSkip(page)).toBeVisible();
  await expect(check).toHaveCount(0);
  await fillQuiz(page, quiz, answers.map((choice, i) => i === 0 ? incorrect : choice));
  await check.click();
  await quizReview(page).click();
  await expect(page.getByText(/Правильный ответ: 30/)).toBeVisible();
  const review = page.locator('.p-study-review-list');
  expect(await review.evaluate(el => {
    const css = getComputedStyle(el);
    return css.paddingInlineStart === css.paddingInlineEnd;
  })).toBe(true);

  await expect(page.getByText(scoreText(quiz.length - 1, quiz))).toBeVisible();
  await page.getByRole('button', { name: 'Пройти ещё раз' }).click();
  await fillQuiz(page, quiz);
  await check.click();
  await expect(page.getByText(scoreText(quiz.length, quiz))).toBeVisible();
  await quizReview(page).click();
  expect(quiz[0].explanation).toMatch(/^Один процент/);
  await expect(page.getByText(`Верно! ${quiz[0].explanation}`, { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
  await expect
    .poll(() => new URL(page.url()).searchParams.get('subject'))
    .toBe('Математика');
  await expect(page.getByText(/Анна Соколова/).first()).toBeVisible();
});

test('устаревшая ссылка ведёт к списку тем', async ({ page }) => {
  await page.goto('/learn/math/missing/');
  await expect(
    page.getByRole('heading', { name: 'Разбор не найден' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Все темы' }).click();
  await expect(
    page.getByRole('link', { name: 'Проценты от числа' }),
  ).toBeVisible();
});

test('стенд: ссылка из разбора открывает анкету', async ({ page }) => {
  test.skip(
    !process.env.E2E_API_URL,
    'Проверка ссылки на анкету требует тестового Django',
  );
  await page.goto('/learn/math/percent/');
  await page.getByRole('link', { name: 'Анкета по предмету' }).click();
  await expect(page).toHaveURL(/\/teachers\/anna-sokolova\/?\?subject=/);
  expect(new URL(page.url()).searchParams.get('subject')).toBe('Математика');
  await expect(page.getByText('Анна Соколова').first()).toBeVisible();
});

test('демо-репетитор выбирает темы своих предметов и сохраняет их в анкете', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Меняет анкету демо-репетитора');
  await login(page, 'anna@toprepet.ru');
  await page.goto('/tutor/profile/edit?step=2');
  const percent = page.getByRole('button', { name: 'Проценты от числа' });
  await expect(percent).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: /Остаток от деления/ })).toHaveCount(0);
  await percent.click();
  const level = page.getByRole('button', { name: '10–11 класс', exact: true });
  if (await level.getAttribute('aria-pressed') === 'false') await level.click();
  const experience = page.getByLabel('Опыт преподавания');
  if (!(await experience.inputValue())) await experience.selectOption('5–10 лет');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  await next.click();
  await expect(page.getByRole('heading', { name: 'Сколько стоят занятия' })).toBeVisible();

  await page.goto('/tutor/profile/edit?step=2');
  await expect(percent).toHaveAttribute('aria-pressed', 'true');
  await next.click(); // Обычное сохранение не сбрасывает выбранную тему.
  await expect(page.getByRole('heading', { name: 'Сколько стоят занятия' })).toBeVisible();

  await page.goto('/tutor/profile/edit?step=2');
  await expect(percent).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Математика', exact: true }).click();
  await expect(percent).toHaveCount(0);
  await page.getByRole('button', { name: 'Информатика', exact: true }).click();
  await expect(page.getByRole('button', { name: /Остаток от деления/ })).toBeVisible();
  await next.click();
  await expect(page.getByRole('heading', { name: 'Сколько стоят занятия' })).toBeVisible();

  await page.goto('/tutor/profile/edit?step=2');
  await page.getByRole('button', { name: 'Математика', exact: true }).click();
  await expect(percent).toHaveAttribute('aria-pressed', 'false');
});

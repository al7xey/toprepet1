import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';
import { chooseAnswer, correctChoices, fillQuiz, percentages, quizGroup, scoreText } from './study-answers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('TRD-326/328/330: возврат из каталога сохраняет результат только в своей теме', async ({ page }) => {
  await page.goto('/learn/math/percent/');
  const { quiz } = percentages;
  const score = page.locator('.p-study-score, [data-score-fraction]');
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  const selected = page.locator('.p-study-practice input:checked');
  const wrong = quiz[0].options.indexOf('130');
  expect(wrong).not.toBe(quiz[0].correct);
  expect(wrong).toBeGreaterThanOrEqual(0);
  await fillQuiz(page, quiz, correctChoices(quiz).map((choice, i) => i === 0 ? wrong : choice));
  await check.click();
  await expect(score).toHaveText(scoreText(quiz.length - 1, quiz));
  await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
  await expect(page.getByText('Анна Соколова').first()).toBeVisible();
  expect([...new URL(page.url()).searchParams]).toEqual([['subject', 'Математика']]);
  await page.goBack();
  await expect(score).toHaveText(scoreText(quiz.length - 1, quiz));
  await expect(page.getByText(/Правильный ответ: 30/)).toBeVisible();
  await expect(quizGroup(page, quiz[0]).getByRole('radio', { name: '130', exact: true })).toBeChecked();
  await expect(selected).toHaveCount(quiz.length);
  await expectNoHorizontalScroll(page);

  await chooseAnswer(page, quiz[0], quiz[0].correct);
  await expect(check).toBeEnabled();
  await expect(page.getByText(/Правильный ответ:/)).toHaveCount(0);
  await check.click();
  await expect(score).toHaveText(scoreText(quiz.length, quiz));
  await page.getByRole('link', { name: 'Все темы', exact: true }).click();
  await page.getByRole('link', { name: 'Линейные уравнения' }).click();
  await expect(check).toBeDisabled();
  await expect(selected).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Линейные уравнения' })).toBeVisible();
  await page.goBack();
  await expect(score).toHaveText(scoreText(quiz.length, quiz));
  await page.goForward();
  await page.getByRole('link', { name: 'Проценты от числа' }).click();
  await expect(check).toBeDisabled();
  await expect(selected).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('TRD-327: обновление страницы сохраняет выбор, но не отменяет сброс попытки', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /hydrat|react error/i.test(message.text())) errors.push(message.text());
  });
  await page.goto('/learn/math/percent/');
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  const selected = page.locator('.p-study-practice input:checked');
  const { quiz } = percentages;
  await fillQuiz(page, quiz);
  await expect(check).toBeEnabled();
  const api = process.env.E2E_API_URL;
  if (api) {
    await page.route(api + '/learn/math/percent', (route) => route.abort(), { times: 1 });
  }
  await page.reload();
  // A transient failure now serves the same bundled quiz; answers survive only a matching edition.
  if (api) await expect(page.getByRole('button', { name: 'Повторить', exact: true })).toHaveCount(0);
  await expect(quizGroup(page, quiz[0]).getByRole('radio', { name: '30', exact: true })).toBeChecked();
  await expect(selected).toHaveCount(quiz.length);
  await check.click();
  await expect(page.locator('.p-study-score, [data-score-fraction]')).toHaveText(scoreText(quiz.length, quiz));
  await page.reload();
  await expect(page.locator('.p-study-score, [data-score-fraction]')).toHaveText(scoreText(quiz.length, quiz));
  await page.getByRole('button', { name: 'Пройти ещё раз' }).click();
  await expect(check).toBeDisabled();
  await page.reload();
  await expect(check).toBeDisabled();
  await expect(selected).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  expect(errors).toEqual([]);
});

test('TRD-327/328: повтор с длинными ответами показывает первый вариант, смена редакции очищает результат', async ({ page, baseURL }) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+(?:\/.*)?$/;
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только локальный HTTP-режим');
  const prompt = 'Как найти цену после скидки 20%?';
  const options = [
    'Умножить первоначальную цену товара на 0,8, поскольку после скидки осталось восемьдесят процентов цены.',
    'Вычесть двадцать рублей из цены товара, потому что размер скидки всегда совпадает с суммой экономии.',
    'Разделить цену товара на двадцать, чтобы получить стоимость после вычета всех процентов скидки.',
    'Умножить цену товара на 0,2 и взять получившуюся сумму за новую цену товара после скидки.',
    'Сначала прибавить к начальной цене двадцать процентов, а затем вычесть из результата ту же сумму.',
  ];
  const quiz = [{ prompt, options, correct: 0, explanation: 'После скидки остаётся 80% начальной цены.' }];
  await page.route(api + '/learn/math/percent', (route) => route.fulfill({ json: {
    title: 'Проценты от числа', subject: 'Математика', subjectKey: 'math', slug: 'percent',
    body: 'Скидку считают от начальной цены товара.', author: 'Тестовый автор', authorId: null, related: [], quiz,
  } }));
  await page.goto('/learn/math/percent/');
  const group = page.getByRole('group', { name: prompt });
  const first = group.getByRole('radio').first();
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  const score = page.locator('.p-study-score, [data-score-fraction]');
  await group.locator('label').last().click();
  await check.press('Enter');
  await expect(score).toHaveText('Верных ответов: 0 из 1');
  await page.getByRole('button', { name: 'Пройти ещё раз' }).press('Enter');
  await expect(first).toBeFocused();
  await expect(check).toBeDisabled();
  await expect(group.locator('input:checked')).toHaveCount(0);
  for (const target of [page.getByRole('heading', { name: prompt }), group.locator('label').first()]) {
    await expect(target).toBeInViewport({ ratio: 0.99 });
    // Пересечение с экраном учитывает и область под закреплёнными панелями.
    expect(await target.evaluate((element) => {
      const { left, width, top, bottom } = element.getBoundingClientRect();
      return [top + 3, bottom - 3].every((y) =>
        element.contains(document.elementFromPoint(left + width / 2, y)),
      );
    })).toBe(true);
  }
  await page.keyboard.press('Space');
  await check.press('Enter');
  await expect(score).toHaveText('Верных ответов: 1 из 1');

  quiz[0] = { ...quiz[0], options: [...options].reverse(), correct: options.length - 1 };
  await page.reload();
  await expect(first).toHaveAccessibleName(options[options.length - 1]);
  await expect(check).toBeDisabled();
  await expect(group.locator('input:checked')).toHaveCount(0);
  await expect(score).toHaveText('Осталось ответить: 1 из 1');
  await expectNoHorizontalScroll(page);
});

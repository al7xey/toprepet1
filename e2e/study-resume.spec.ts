import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';
import { correctChoices, expectQuizStep, expectUngradedQuiz, fillQuiz, percentages, quizBack, quizGroup, quizNext, quizRepeat, quizReview, quizScore, quizSubmit, scoreText } from './study-answers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('TRD-326/328/330: возврат из каталога сохраняет результат только в своей теме', async ({ page }) => {
  await page.goto('/learn/math/percent/');
  const { quiz } = percentages;
  const score = quizScore(page);
  const wrong = quiz[0].options.indexOf('130');
  expect(wrong).not.toBe(quiz[0].correct);
  expect(wrong).toBeGreaterThanOrEqual(0);
  await fillQuiz(page, quiz, correctChoices(quiz).map((choice, i) => i === 0 ? wrong : choice));
  await quizSubmit(page).click();
  await expect(score).toHaveText(scoreText(quiz.length - 1, quiz));
  await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
  await expect(page.getByText('Анна Соколова').first()).toBeVisible();
  expect([...new URL(page.url()).searchParams]).toEqual([['subject', 'Математика']]);
  await page.goBack();
  await expect(score).toHaveText(scoreText(quiz.length - 1, quiz));
  await quizReview(page).click();
  await expect(page.getByText(/Правильный ответ: 30/)).toBeVisible();
  await expect(page.getByText('Ваш ответ: 130', { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await quizRepeat(page).click();
  await expectUngradedQuiz(page);
  await fillQuiz(page, quiz);
  await quizSubmit(page).click();
  await expect(score).toHaveText(scoreText(quiz.length, quiz));
  await page.getByRole('link', { name: 'Все темы', exact: true }).click();
  await page.getByRole('link', { name: 'Линейные уравнения' }).click();
  await expectUngradedQuiz(page);
  await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Линейные уравнения' })).toBeVisible();
  await page.goBack();
  await expect(score).toHaveText(scoreText(quiz.length, quiz));
  await page.goForward();
  await page.getByRole('link', { name: 'Проценты от числа' }).click();
  await expectQuizStep(page, quiz, 0);
  await expectUngradedQuiz(page);
  await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('TRD-327: обновление страницы сохраняет выбор, но не отменяет сброс попытки', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /hydrat|react error/i.test(message.text())) errors.push(message.text());
  });
  await page.goto('/learn/math/percent/');
  const { quiz } = percentages;
  const last = quiz.length - 1;
  await fillQuiz(page, quiz);
  await expect(quizSubmit(page)).toBeEnabled();
  const api = process.env.E2E_API_URL;
  if (api) {
    await page.route(api + '/learn/math/percent', (route) => route.abort(), { times: 1 });
  }
  await page.reload();
  // A transient failure now serves the same bundled quiz; both cursor and
  // answers survive only a matching edition.
  if (api) await expect(page.getByRole('button', { name: 'Повторить', exact: true })).toHaveCount(0);
  await expectQuizStep(page, quiz, last);
  await expectUngradedQuiz(page);
  for (let i = last; i >= 0; i--) {
    await expect(quizGroup(page, quiz[i]).getByRole('radio', { name: quiz[i].options[quiz[i].correct], exact: true })).toBeChecked();
    if (i > 0) await quizBack(page).click();
  }
  for (let i = 0; i < last; i++) await quizNext(page).click();
  await quizSubmit(page).click();
  await expect(quizScore(page)).toHaveText(scoreText(quiz.length, quiz));
  await page.reload();
  await expect(quizScore(page)).toHaveText(scoreText(quiz.length, quiz));
  await quizRepeat(page).click();
  await expectQuizStep(page, quiz, 0);
  await page.reload();
  await expectQuizStep(page, quiz, 0);
  await expectUngradedQuiz(page);
  await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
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
  const check = quizSubmit(page);
  const score = quizScore(page);
  await group.locator('label').last().click();
  await check.press('Enter');
  await expect(score).toHaveText('Верных ответов: 0 из 1');
  await page.getByRole('button', { name: 'Пройти ещё раз' }).press('Enter');
  const legend = group.locator('legend');
  await expect(legend).toBeFocused();
  await expect(check).toBeDisabled();
  await expect(group.locator('input:checked')).toHaveCount(0);
  for (const target of [legend, group.locator('label').first()]) {
    await expect(target).toBeInViewport({ ratio: 0.99 });
    // Real pointer coordinates also work under WebKit's root CSS zoom, where
    // raw DOMRect values differ from what the user sees on the screen.
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    for (const y of [box!.y+3,box!.y+box!.height-3]) {
      const probe = await target.evaluateHandle(element => {
        const observed: {hit:boolean|null} = {hit:null};
        document.addEventListener('mousemove',event => {
          observed.hit = event.target instanceof Node && element.contains(event.target);
        },{once:true,capture:true});
        return observed;
      });
      await page.mouse.move(box!.x+box!.width/2,y);
      await expect.poll(()=>probe.evaluate(observed=>observed.hit)).toBe(true);
      await probe.dispose();
    }
  }
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Space');
  await check.press('Enter');
  await expect(score).toHaveText('Верных ответов: 1 из 1');

  quiz[0] = { ...quiz[0], options: [...options].reverse(), correct: options.length - 1 };
  await page.reload();
  await expect(first).toHaveAccessibleName(options[options.length - 1]);
  await expect(check).toBeDisabled();
  await expect(group.locator('input:checked')).toHaveCount(0);
  await expectUngradedQuiz(page);
  await expectNoHorizontalScroll(page);
});

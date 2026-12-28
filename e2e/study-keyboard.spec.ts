import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';
import { chooseStudySubject, studySubject, builtInTopic, expectQuizStep, expectUngradedQuiz, percentages, quizBack, quizGroup, quizNext, quizRepeat, quizReview, quizScore, quizSubmit, scoreText, wrongChoice } from './study-answers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  test(`TRD-302 TRD-312 TRD-320 TRD-323 TRD-325 TRD-327 TRD-330: гость видит результат и повтор с клавиатуры, ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Размер окна задаёт сценарий');
    await page.setViewportSize({ width, height });
    await page.goto('/learn/');
    await chooseStudySubject(page, 'Математика');
    await page.getByRole('link', { name: 'Проценты от числа' }).click();
    const { quiz } = percentages;
    const question = quizGroup(page, quiz[0]);
    await expectQuizStep(page, quiz, 0);
    await page.reload();
    await expectQuizStep(page, quiz, 0);

    const last = quiz.length - 1;
    async function selectWithKeyboard(questionIndex: number, option: number) {
      const group = quizGroup(page, quiz[questionIndex]);
      const first = group.getByRole('radio').first();
      await expect(group.locator('legend')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(first).toBeFocused();
      if (option === 0) await page.keyboard.press('Space');
      else for (let move = 0; move < option; move++) await page.keyboard.press('ArrowDown');
      await expect(group.getByRole('radio').nth(option)).toBeChecked();
      await page.keyboard.press('Tab');
      if (questionIndex > 0) {
        await expect(quizBack(page)).toBeFocused();
        await page.keyboard.press('Tab');
      }
      const advance = questionIndex === last ? quizSubmit(page) : quizNext(page);
      await expect(advance).toBeFocused();
      await expect(advance).toBeInViewport();
      await page.keyboard.press('Enter');
      if (questionIndex < last) await expect(quizGroup(page, quiz[questionIndex + 1]).locator('legend')).toBeFocused();
    }

    await question.locator('legend').focus();
    const wrong = new Set([0, last]);
    for (const [i, entry] of quiz.entries()) {
      // The first question still validates native ArrowDown.
      const option = i === 0 ? 1 : wrong.has(i) ? wrongChoice(entry) : entry.correct;
      if (wrong.has(i)) expect(option).not.toBe(entry.correct);
      await selectWithKeyboard(i, option);
    }
    const score = quizScore(page);
    await expect(score).toHaveText(scoreText(quiz.length - wrong.size, quiz));
    await expect(page.getByRole('heading', { name: 'Результат теста', exact: true })).toBeFocused();
    const repeat = quizRepeat(page);
    await expect(repeat).toBeInViewport({ ratio: 0.99 });
    await expect(score).toBeInViewport({ ratio: 0.99 });
    if (width > 760) {
      const [buttonBox, scoreBox] = await Promise.all([repeat.boundingBox(), score.boundingBox()]);
      expect(buttonBox).not.toBeNull();
      expect(scoreBox).not.toBeNull();
      expect(Math.abs(buttonBox!.x + buttonBox!.width / 2 - scoreBox!.x - scoreBox!.width / 2)).toBeLessThan(2);
    }
    await quizReview(page).press('Enter');
    const lastQuestion = quiz[last];
    const mistake = page.getByText(`Правильный ответ: ${lastQuestion.options[lastQuestion.correct]}. ${lastQuestion.explanation}`, { exact: true });
    await expect(mistake).toBeVisible();
    await repeat.press('Enter');
    await expect(question.locator('legend')).toBeFocused();
    await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
    await expectUngradedQuiz(page);
    for (const [index, entry] of quiz.entries()) await selectWithKeyboard(index, entry.correct);
    await expect(score).toHaveText(scoreText(quiz.length, quiz));
    await expect(repeat).toBeInViewport({ ratio: 0.99 });
    await expectNoHorizontalScroll(page);

    await page.getByRole('link', { name: 'Все темы', exact: true }).click();
    await expect(studySubject(page, 'Математика')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('link', { name: 'Линейные уравнения' }).click();
    await expectQuizStep(page, builtInTopic('math', 'equation').quiz, 0);
    await expectUngradedQuiz(page);
    await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
    await expect(page).toHaveURL(/\/teachers\/?\?/);
    expect([...new URL(page.url()).searchParams]).toEqual([['subject', 'Математика']]);
    await expect(page.getByText('Анна Соколова').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

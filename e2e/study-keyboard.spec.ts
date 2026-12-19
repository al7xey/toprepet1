import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';
import { builtInTopic, percentages, quizGroup, scoreText, wrongChoice } from './study-answers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  test(`TRD-302 TRD-312 TRD-320 TRD-323 TRD-325 TRD-327 TRD-330: гость видит результат и повтор с клавиатуры, ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Размер окна задаёт сценарий');
    await page.setViewportSize({ width, height });
    await page.goto('/learn/');
    const subject = page.getByLabel('Предмет', { exact: true });
    await subject.selectOption('Математика');
    await page.getByRole('link', { name: 'Проценты от числа' }).click();
    const { quiz } = percentages;
    const question = quizGroup(page, quiz[0]);
    await expect(question).toBeVisible();
    await page.reload();
    await expect(question).toBeVisible();
    const choices = question.getByRole('radio');
    async function selectWithKeyboard(questionIndex: number, option: number) {
      const group = quizGroup(page, quiz[questionIndex]);
      const first = group.getByRole('radio').first();
      await expect(first).toBeFocused();
      if (option === 0) await page.keyboard.press('Space');
      else for (let move = 0; move < option; move++) await page.keyboard.press('ArrowDown');
      await expect(group.getByRole('radio').nth(option)).toBeChecked();
      await page.keyboard.press('Tab');
    }
    await choices.first().focus();
    const last = quiz.length - 1;
    const wrong = new Set([0, last]);
    for (const [i, entry] of quiz.entries()) {
      // The first question still validates native ArrowDown. The last wrong
      // answer is close enough to the summary to check during result reveal.
      const option = i === 0 ? 1 : wrong.has(i) ? wrongChoice(entry) : entry.correct;
      if (wrong.has(i)) expect(option).not.toBe(entry.correct);
      await selectWithKeyboard(i, option);
    }
    const check = page.getByRole('button', { name: 'Проверить', exact: true });
    await expect(check).toBeFocused();
    await page.keyboard.press('Enter');
    const score = page.locator('.p-study-score, [data-score-fraction]');
    await expect(score).toHaveText(scoreText(quiz.length - wrong.size, quiz));
    const repeat = page.getByRole('button', { name: 'Пройти ещё раз' });
    await expect(repeat).toBeFocused();
    await expect(repeat).toBeInViewport({ ratio: 0.99 });
    await expect(score).toBeInViewport({ ratio: 0.99 });
    if (width > 760) {
      const [buttonBox, scoreBox] = await Promise.all([repeat.boundingBox(), score.boundingBox()]);
      expect(buttonBox).not.toBeNull();
      expect(scoreBox).not.toBeNull();
      expect(Math.abs(buttonBox!.x + buttonBox!.width / 2 - scoreBox!.x - scoreBox!.width / 2)).toBeLessThan(2);
    }
    const lastQuestion = quiz[last];
    const mistake = page.getByText(`Правильный ответ: ${lastQuestion.options[lastQuestion.correct]}. ${lastQuestion.explanation}`, { exact: true });
    await expect(mistake).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press('Enter');
    await expect(choices.first()).toBeFocused();
    await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
    await expect(check).toBeDisabled();
    for (const [index, entry] of quiz.entries()) await selectWithKeyboard(index, entry.correct);
    await expect(check).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(score).toHaveText(scoreText(quiz.length, quiz));
    await expect(repeat).toBeInViewport({ ratio: 0.99 });
    await expectNoHorizontalScroll(page);

    await page.getByRole('link', { name: 'Все темы', exact: true }).click();
    await expect(subject).toHaveValue('Математика');
    await page.getByRole('link', { name: 'Линейные уравнения' }).click();
    await page.locator('.p-study-practice fieldset').first().waitFor();
    const size = await page.locator('.p-study-practice fieldset').count();
    expect(size).toBe(builtInTopic('math', 'equation').quiz.length);
    await expect(page.locator('.p-study-score')).toHaveText(`Осталось ответить: ${size} из ${size}`);
    await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
    await expect(page).toHaveURL(/\/teachers\/?\?/);
    expect([...new URL(page.url()).searchParams]).toEqual([['subject', 'Математика']]);
    await expect(page.getByText('Анна Соколова').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';
import { chooseAnswer, expectQuizStep, expectUngradedQuiz, percentages, quizBack, quizGroup, quizNext, quizRepeat, quizReview, quizScore, quizSkip, quizSubmit, scoreText, wrongChoice } from './study-answers';

test('TRD-322/326/327: один вопрос, пропуск, возврат к выбору, сдача и повтор', async ({ page }) => {
  await page.goto('/learn/math/percent/');
  const { quiz } = percentages;
  const last = quiz.length - 1;
  await expectQuizStep(page, quiz, 0);
  await expect(quizBack(page)).toBeDisabled();
  await expect(quizSkip(page)).toBeVisible();
  await expect(quizNext(page)).toHaveCount(0);
  const firstWrong = wrongChoice(quiz[0]);
  await chooseAnswer(page, quiz[0], firstWrong);
  await expect(quizSkip(page)).toHaveCount(0);
  await quizNext(page).click();
  await expectQuizStep(page, quiz, 1);
  await expect(quizGroup(page, quiz[0])).toHaveCount(0);
  await quizBack(page).click();
  const retained = quizGroup(page, quiz[0]).getByRole('radio', { name: quiz[0].options[firstWrong], exact: true });
  await expect(retained).toBeChecked();
  await quizNext(page).click();
  // Skip the second question. Navigation stays available; grading does not.
  for (let i = 1; i < quiz.length; i++) {
    await expectQuizStep(page, quiz, i);
    if (i === 1) {
      await expect(quizNext(page)).toHaveCount(0);
      await quizSkip(page).click();
      continue;
    }
    await chooseAnswer(page, quiz[i], quiz[i].correct);
    if (i !== last) await quizNext(page).click();
  }
  await expect(quizSubmit(page)).toBeDisabled();
  await expect(quizSkip(page)).toHaveCount(0);
  await expect(quizNext(page)).toHaveCount(0);
  await expectUngradedQuiz(page);
  await expect(page.getByText(`Осталось ответить: 1 из ${quiz.length}`, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'К пропущенному вопросу', exact: true }).click();
  await expectQuizStep(page, quiz, 1);
  await chooseAnswer(page, quiz[1], quiz[1].correct);
  for (let i = 1; i < last; i++) await quizNext(page).click();
  await expect(quizSubmit(page)).toBeEnabled();
  await expectUngradedQuiz(page);
  await quizSubmit(page).click();
  await expect(quizScore(page)).toHaveText(scoreText(last, quiz));
  await expect(page.getByText(/Правильный ответ:/).filter({ visible: true })).toHaveCount(0);
  await quizReview(page).click();
  await expect(page.getByText(/Правильный ответ:/)).toBeVisible();
  await quizRepeat(page).click();
  await expectQuizStep(page, quiz, 0);
  await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
  await expectUngradedQuiz(page);
  await expectNoHorizontalScroll(page);
});

test('TRD-338/371/372/373: длинное условие не обрезается, отмена сохраняет историю', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Демонстрационная история');
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  await expect(page.locator('.as-thread .tg-text').first()).toBeVisible();
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect.poll(() => field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await field.fill('Условие задачи');
  await field.press('Shift+Enter');
  await field.pressSequentially('123');
  await expect(field).toHaveValue('Условие задачи\n123');
  await expect.poll(() => field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  const question = 'а'.repeat(1501);
  await field.fill(question);
  await field.press('Enter');
  await expect(field).toHaveValue(question);
  await expect(field).toHaveAccessibleDescription(/Сократите вопрос.*1501 \/ 1500/);
  const send = page.locator('.as-compose .tg-send');
  await expect(send).toBeDisabled();
  await field.fill(question.slice(0, 1500));
  await expect(send).toBeEnabled();
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  const current = page.locator('.as-history-list li[aria-current="true"]');
  await expect(current).toHaveCount(1);
  const conversation = current.getByRole('button', { name: 'Разговор без вопроса', exact: true });
  await expect(conversation).toBeVisible();
  await expect(current.getByText(/Помогу разобраться с заданием/)).toBeVisible();
  await expect(page.getByText(/без фото задания/)).toHaveCount(0);
  await current.getByRole('button', { name: 'Удалить текущий разговор' }).click();
  await expect(page.locator('.as-delete-title')).not.toBeEmpty();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(current).toBeVisible();
  await conversation.click();
  await expect(field).toHaveValue(question.slice(0, 1500));
  await expectNoHorizontalScroll(page);
});

test('TRD-386: можно исправить длинную почту после запроса ссылки', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Не отправлять настоящие письма');
  await page.goto('/reset-password');
  const email = 'a'.repeat(55) + '@example.invalid';
  const address = page.getByLabel('Почта', { exact: true });
  await address.fill(email);
  await page.getByRole('button', { name: 'Отправить ссылку' }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Изменить почту' }).click();
  await expect(address).toHaveValue(email);
});

test('На последнем вопросе главное действие ведёт к пропуску, затем сдаёт заполненный тест', async ({ page }) => {
  await page.goto('/learn/math/percent/?practice=library');
  const { quiz } = percentages;
  for (let i = 1; i < quiz.length; i++) await quizSkip(page).click();
  const skip = page.getByRole('button', { name: 'К пропущенному вопросу' });
  await expect(page.getByText('Ответы: 0 из ' + quiz.length)).toBeVisible();
  const primary = page.locator('.p-study-practice .btn-primary');
  await expect(primary).toHaveCount(1);
  await expect(primary).toHaveAccessibleName('К пропущенному вопросу');
  await expect(quizSubmit(page)).toBeDisabled();
  await expect(quizSkip(page)).toHaveCount(0);
  await expect(quizNext(page)).toHaveCount(0);
  await skip.click();
  await expectQuizStep(page, quiz, 0);
  for (const [i, q] of quiz.entries()) {
    await chooseAnswer(page, q, q.correct);
    if (i < quiz.length - 1) await quizNext(page).click();
  }
  await expect(skip).toHaveCount(0);
  await expect(primary).toHaveAccessibleName('Сдать тест');
  await quizSubmit(page).click();
  await expect(quizScore(page)).toHaveText(scoreText(quiz.length, quiz));
});

import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const server = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(!loopback.test(server ?? '') || !loopback.test(process.env.E2E_BASE_URL ?? ''),
  'Только изолированный Django/PostgreSQL с синтетическими аккаунтами');

const taskUrl = 'https://classroom.example.invalid/worksheets/PresentPerfectAndPastSimple/PresentPerfectAndPastSimple_ExercisesWithTeacherComments_and_AudioFiles_CompleteEdition';
const recordPath = '/lessons/l-4/record';
const lessonPath = '/me/lessons/l-4';

async function seedHomework(page: Page) {
  // Save a real completed-lesson record through the fixture tutor account.
  const teacher = await page.context().browser()!.newPage({ baseURL: process.env.E2E_BASE_URL });
  try {
    await login(teacher, 'tutor');
    await teacher.goto('/tutor/lessons/l-4');
    await teacher.getByLabel('Что разобрали', { exact: true }).fill('Сравнили Present Perfect и Past Simple.');
    await teacher.getByLabel('Следующее задание', { exact: true }).fill('Решите задания 1–3 по ссылке:\n' + taskUrl);
    await teacher.getByRole('button', { name: /Сохранить итог|Обновить итог/ }).click();
    await expect(teacher.getByText('Итог занятия сохранён, ученик его увидит', { exact: true })).toBeVisible();
  } finally { await teacher.close(); }
}

test('длинная ссылка задания остаётся в карточке истории', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Сценарий задаёт ширину явно');
  await page.setViewportSize({ width: 320, height: 680 });
  await seedHomework(page);
  await login(page, 'student');
  await page.goto('/me/history');
  const summary = page.getByRole('region', { name: 'Сводка', exact: true });
  const homework = summary.getByRole('link', { name: /PresentPerfectAndPastSimple/ });
  await expect(homework).toHaveAttribute('href', lessonPath);
  await expect(homework).toContainText(taskUrl);
  const widths = await homework.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const card = element.getBoundingClientRect();
    const parent = element.closest('.lh-summary')!.getBoundingClientRect();
    return {
      cardFits: card.right <= parent.right + 1,
      glyphsFit: [...range.getClientRects()].some((rect) => rect.width > 0) && [...range.getClientRects()].every((rect) => rect.right <= card.right + 1),
    };
  });
  expect(widths).toEqual({ cardFits: true, glyphsFit: true });
  await expectNoHorizontalScroll(page);
});

test('итог урока можно повторить после сбоя, фокус остаётся в восстановленном блоке', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Сценарий задаёт ширину явно');
  await page.setViewportSize({ width: 390, height: 844 });
  await seedHomework(page);
  await login(page, 'student');
  await page.route(server + recordPath, (route) => route.abort('failed'), { times: 1 });
  await page.goto(lessonPath);
  const summary = page.getByRole('region', { name: 'Итог занятия', exact: true });
  await expect(summary.getByRole('alert')).toContainText('Не удалось загрузить итог занятия.');
  await summary.getByRole('button', { name: 'Повторить', exact: true }).press('Enter');
  await expect(summary.getByRole('textbox', { name: 'Ваш ответ на задание', exact: true })).toBeVisible();
  await expect(summary).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('после ошибки черновик остаётся, а запоздалый ответ сервера не стирает новую правку', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Сценарий задаёт ширину явно');
  await page.setViewportSize({ width: 320, height: 680 });
  await seedHomework(page);
  await login(page, 'student');
  await page.goto(lessonPath);
  const answer = page.getByRole('textbox', { name: 'Ваш ответ на задание', exact: true });
  const send = page.getByRole('button', { name: /Отправить ответ|Обновить ответ/ });
  const form = page.locator('.lr-form').filter({ has: answer });
  const initial = 'I have finished the first exercise.';
  const edit = 'I have also added a second sentence.';
  await answer.fill(initial);
  // A real failed write followed by a successful read must retain the draft and restore the submit action.
  // Interception is of the POST, not an aborted CORS preflight which can wait for the transport timeout.
  let firstWrites = 0;
  await page.route(server + recordPath + '/answer', (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    firstWrites++;
    if (firstWrites > 1) return route.continue();
    return route.fulfill({ status: 503, json: { message: 'Временная ошибка отправки' } });
  });
  await expect(send).toBeEnabled();
  await send.press('Enter');
  const failure = form.getByRole('alert');
  await expect(failure).toContainText('Текст остался в поле.');
  expect(firstWrites).toBe(1);
  await page.unroute(server + recordPath + '/answer');
  await expect(form.locator('.p-student-answer-feedback')).toBeFocused();
  await expect(answer).toHaveValue(initial);
  await page.keyboard.press('Tab');
  await expect(send).toBeFocused();

  let release!: () => void;
  let reached!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const requested = new Promise<void>((resolve) => { reached = resolve; });
  await page.route(server + recordPath + '/answer', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    reached();
    await wait;
    await route.continue();
  });
  try {
    await send.press('Enter');
    await requested;
    await answer.fill(edit);
  } finally { release(); }
  await expect(page.getByText('Ответ отправлен, ждёт проверки', { exact: true })).toBeVisible();
  await expect(answer).toHaveValue(edit);
  await expect(answer).toBeFocused();
  await expect(form.getByText('Новые изменения ещё не отправлены.', { exact: true })).toBeVisible();
  await send.press('Enter');
  await expect(form.getByText('Новые изменения ещё не отправлены.', { exact: true })).toHaveCount(0);
  await expect(send).toBeDisabled();
  await expectNoHorizontalScroll(page);
});

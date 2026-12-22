import { expect, test, type Locator, type Page } from '@playwright/test';
import { login } from './helpers';
import { chooseAnswer, expectQuizStep, percentages, quizBack, quizGroup, quizNext, quizRepeat, quizScore, quizSubmit, wrongChoice } from './study-answers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

async function center(page: Page, target: Locator) {
  // Unlike locator.click() this never scrolls or tries a different hit point.
  // Use browser viewport coordinates (root CSS zoom in WebKit reports
  // document-space DOMRects, not the physical pointer coordinates).
  const b = await target.boundingBox();
  expect(b).not.toBeNull();
  const point = { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 };
  const reached = await target.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point);
  expect(reached, 'the centre of the painted action must receive the input').toBe(true);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

async function expectSeparateDock(page: Page) {
  const edge = await page.locator('main').evaluate(el => el.getBoundingClientRect().bottom);
  const dock = await page.getByRole('navigation', { name: 'Разделы', exact: true }).boundingBox();
  expect(dock).not.toBeNull();
  expect(edge, 'no content may paint underneath a navigation destination').toBeLessThanOrEqual(dock!.y);
}

test.beforeEach(async ({ baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'The scenario chooses each viewport');
  test.skip(!!process.env.E2E_API_URL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL ?? ''), 'Isolated local demo data only');
});

for (const [width, height] of [[320, 568], [360, 800]]) {
  test(`Each of ten quiz actions receives a real tap at ${width}×${height}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      await login(page, 'student');
      await page.goto('/learn/math/percent?practice=library');
      const quiz = percentages.quiz;
      await expectSeparateDock(page);
      for (const [i, question] of quiz.entries()) {
        await expectQuizStep(page, quiz, i);
        await chooseAnswer(page, question, question.correct);
        const button = i === quiz.length - 1 ? quizSubmit(page) : quizNext(page);
        // Question one is below the article, not automatically focused on entry.
        if (i === 0) await button.scrollIntoViewIfNeeded();
        await center(page, button);
      }
      await expect(quizScore(page)).toContainText('10 из 10');
    } finally { await context.close(); }
  });
}

test('A short quiz exposes the next action after an answer without overlaying other choices', async ({ page }) => {
  // A reflow check at 640×319 CSS px, independently of native Firefox zoom.
  await page.setViewportSize({ width: 640, height: 319 });
  await login(page, 'student');
  await page.goto('/learn/math/percent?practice=library');
  const quiz = percentages.quiz;
  await expectSeparateDock(page);
  for (const [i, question] of quiz.entries()) {
    await expectQuizStep(page, quiz, i);
    const action = i === quiz.length - 1 ? quizSubmit(page) : quizNext(page);
    const pick = async (choice: number) => {
      const radio = quizGroup(page, question).getByRole('radio', { name: question.options[choice], exact: true });
      const label = radio.locator('..');
      await label.scrollIntoViewIfNeeded();
      await center(page, label);
      await expect(radio).toBeChecked();
      await expect(action).toBeInViewport({ ratio: .99 }); // no action scroll after the answer
    };
    if (i === 1) await pick(wrongChoice(question));
    await pick(question.correct); // includes changing the choice instead of advancing
    await center(page, action);
  }
  await expect(quizScore(page)).toContainText('10 из 10');
  await quizRepeat(page).click();
  await expectQuizStep(page, quiz, 0);
  await expect(quizGroup(page, quiz[0]).getByRole('radio', { checked: true })).toHaveCount(0);
});

test('Keyboard selection in the short quiz stays on a readable focused answer', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 319 });
  await login(page, 'student');
  await page.goto('/learn/math/percent?practice=library');
  const quiz = percentages.quiz;
  await chooseAnswer(page, quiz[0], quiz[0].correct);
  await quizNext(page).click();
  await expectQuizStep(page, quiz, 1);
  const radios = quizGroup(page, quiz[1]).getByRole('radio');
  await page.keyboard.press('Tab');
  await expect(radios.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const selected = radios.nth(1);
  await expect(selected).toBeChecked();
  await expect(selected).toBeFocused();
  await expect(selected.locator('..')).toBeInViewport({ ratio: .99 });
  await page.keyboard.press('Tab');
  await expect(quizBack(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(quizNext(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expectQuizStep(page, quiz, 2);
});

test('Compact moderation search submits rather than opening a dock destination', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 319 }); // CSS viewport, not a claim of native zoom
  await login(page, 'admin');
  await page.goto('/admin/chat-reports');
  const field = page.getByRole('textbox', { name: 'Номер обращения' });
  await field.fill('LOCAL-123');
  await field.press('Tab');
  const search = page.getByRole('button', { name: 'Найти', exact: true });
  await expect(search).toBeFocused();
  await expectSeparateDock(page);
  await center(page, search);
  await expect(page.getByText('Жалоба с таким номером не найдена')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('id')).toBe('LOCAL-123');
});

test('Sign-in stays tappable in a short open menu', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 319 });
  await page.goto('/learn');
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  const menu = page.getByRole('dialog', { name: 'Меню сайта' });
  const signIn = menu.getByRole('link', { name: 'Войти', exact: true });
  await expect(signIn).toBeVisible();
  await center(page, signIn);
  await expect(page).toHaveURL(/\/login\/?$/);
});

test('A selected slot can be booked without reaching the end of a short desktop profile', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await login(page, 'student');
  await page.goto('/teachers/ekaterina-morozova/');
  await page.locator('button.slot:not(:disabled)').first().click();
  const book = page.getByRole('link', { name: 'Записаться на урок', exact: true });
  await expect(page.locator('.slot[aria-pressed=true]')).toBeVisible(); // no additional scroll before clicking
  expect(await page.evaluate(() => scrollY < document.documentElement.scrollHeight - innerHeight - 80)).toBe(true);
  await center(page, book);
  await expect(page.getByRole('heading', { name: 'Запись на урок' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('start')).toBeTruthy();
});

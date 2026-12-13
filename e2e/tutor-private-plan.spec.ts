import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });
const http = !!process.env.E2E_API_URL;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(
  http &&
    (process.env.E2E_NEW_PHASE !== 'lesson-plan' ||
      !local.test(process.env.E2E_API_URL!) ||
      !local.test(process.env.E2E_BASE_URL ?? '')),
  'Изолированный локальный стенд с тестовыми уроками',
);

async function focusVisible(control: Locator) {
  await expect(control).toBeFocused();
  await expect
    .poll(() =>
      control.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(left + width / 2, top + height / 2),
        );
      }),
    )
    .toBe(true);
}

async function holdResponse(page: Page, path: string) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = page.waitForRequest(path);
  await page.route(
    path,
    async (route) => {
      const response = await route.fetch();
      await gate;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return { release, requested };
}

test('Личный план: поздний черновик не затирает ручные изменения; отмена и повторный вход сохраняют приватность', async ({
  page,
  browserName,
}, info) => {
  await login(page, 'tutor');
  await page.goto('/tutor/lessons');
  await page.locator('main a[href*="/tutor/lessons/l-1"]').first().click();
  const topic = page.getByRole('textbox', {
    name: 'Тема занятия',
    exact: true,
  });
  const draft = page.getByRole('button', { name: 'Составить черновик плана' });
  const plan = page.getByRole('textbox', { name: 'План занятия', exact: true });
  const save = page.getByRole('button', { name: 'Сохранить для себя' });
  const share = page.getByRole('button', {
    name: 'Сохранить и показать ученику',
  });
  const undo = page.getByRole('button', { name: 'Отменить правки' });
  const privateStatus = page.getByText('План виден только вам.', {
    exact: true,
  });
  const saved =
    'Повторить вопросы в Past Simple. ' + browserName + ' ' + info.project.name;
  const edited = saved + '\nНачать с неправильных глаголов.';

  await topic.fill('Past Simple');
  await topic.press('Tab');
  await focusVisible(draft);
  await draft.press('Enter');
  await focusVisible(plan);
  await plan.fill(saved);
  await expect(draft).toBeDisabled();
  await plan.press('Tab');
  await focusVisible(save);
  const saving = http ? await holdResponse(page, '**/lessons/l-1/plan') : null;
  await save.press('Enter');
  if (saving) {
    try {
      expect((await saving.requested).postDataJSON()).toEqual({
        text: saved,
        share: false,
      });
      await expect(plan).not.toBeEditable();
      await expect(share).toBeDisabled();
      await expect(undo).toBeDisabled();
    } finally {
      saving.release();
    }
  }
  await expect(privateStatus).toBeVisible();
  await expect(save).toBeDisabled();
  await focusVisible(plan);
  await page.reload();
  await expect(plan).toHaveValue(saved);
  await expect(privateStatus).toBeVisible();

  if (http) {
    await topic.fill('Future Simple');
    const generating = await holdResponse(page, '**/assistant/lesson-plan');
    try {
      await draft.press('Enter');
      await generating.requested;
      await plan.fill(edited);
    } finally {
      generating.release();
    }
    await expect(draft).not.toHaveAttribute('aria-busy', 'true');
  } else {
    await plan.fill(edited);
  }
  await expect(plan).toHaveValue(edited);
  await expect(page.getByText('Есть несохранённые изменения.')).toBeVisible();
  await expect(draft).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await undo.press('Enter');
  await focusVisible(plan);
  await expect(plan).toHaveValue(saved);
  await expect(privateStatus).toBeVisible();
  await expect(undo).toHaveCount(0);

  if (http) {
    const student = await page.context().browser()!.newPage({
      baseURL: process.env.E2E_BASE_URL,
      viewport: page.viewportSize(),
    });
    try {
      await login(student, 'student');
      const read = student.waitForResponse('**/lessons/l-1/record');
      await student.goto('/me/lessons/l-1');
      expect(await (await read).json()).toBeNull();
      await expect(student.getByText(saved)).toHaveCount(0);
    } finally {
      await student.close();
    }
  } else {
    // В демо пользователи должны видеть одну и ту же базу localStorage.
    const student = await page.context().newPage();
    await student.goto('/tutor/account/settings');
    await student.getByRole('button', { name: 'Выйти', exact: true }).click();
    await student
      .getByRole('dialog')
      .getByRole('button', { name: 'Выйти', exact: true })
      .click();
    await expect(student).not.toHaveURL(/\/tutor\/account\/settings/);
    await login(student, 'student');
    await student.goto('/me/lessons/l-1');
    await expect(
      student.getByText('Урок подтверждён.', { exact: false }).first(),
    ).toBeVisible();
    await expect(student.getByText(saved)).toHaveCount(0);
  }
});

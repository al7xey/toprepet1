import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TRD-498: добавление материала не стирает следующий текст, в анкете только отправленная версия', async ({
  page,
  baseURL,
  browserName,
}, info) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(
    !local.test(baseURL ?? '') || (!!api && !local.test(api)),
    'Только локальный стенд',
  );
  const example = info.project.name + ' ' + browserName;
  const first = 'Время Past Simple · ' + example;
  const second = 'Время Present Simple';
  const original = 'Правильные глаголы\nДобавляем окончание -ed.';
  const draft = 'Настоящее время: примеры · ' + example;
  const title = page.getByLabel('Название');
  const subject = page.getByLabel('Предмет');
  const body = page.getByLabel('Текст материала');
  const submit = page.getByRole('button', { name: 'Добавить в анкету' });

  await login(page, 'tutor');
  await page.goto('/tutor/materials');
  await expect(submit).toBeDisabled();
  await title.fill(first);
  await subject.fill('Английский язык');
  await body.fill(original);
  await expectNoHorizontalScroll(page);

  // Hold just the POST response; demo uses an in-browser timer instead.
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  if (api) {
    await page.route(api + '/tutor/materials', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      await pending;
      await route.fulfill({ response });
    });
  } else {
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
  }
  try {
    await submit.click();
    await expect(submit).toBeDisabled();
    await title.fill(second);
    await body.fill(draft);
  } finally {
    release();
    if (!api) await page.clock.resume();
  }
  const saved = page.getByText(first, { exact: true });
  await expect(saved).toBeVisible();
  await expect(
    page.locator('.lh-record').filter({ has: saved }).locator('p'),
  ).toHaveText(original);
  await expect(
    page.getByText('Материал добавлен. Новые правки остались в форме.'),
  ).toBeVisible();
  await expect(title).toHaveValue(second);
  await expect(body).toHaveValue(draft);
  await expect(subject).toHaveValue('Английский язык');
  await expectNoHorizontalScroll(page);

  await page.reload();
  await expect(saved).toHaveCount(1);
  await expect(page.getByText(draft, { exact: true })).toHaveCount(0);
  await page.goto('/teachers/ekaterina-morozova');
  await page.getByText(first, { exact: true }).click();
  await expect(
    page.locator('details[open]').filter({ has: saved }).locator('p'),
  ).toHaveText(original);
  await expect(page.getByText(second, { exact: true })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await page.goto('/tutor/materials');
  await expect(saved).toBeVisible();
  await expect(title).toBeEmpty();

  const followup = second + ' · ' + example;
  await title.fill(followup);
  await subject.fill('Английский язык');
  await body.fill(draft);
  await submit.click();
  await expect(title).toBeEmpty();
  await expect(subject).toBeEmpty();
  await expect(body).toBeEmpty();
  await expect(submit).toBeDisabled();

  // Keep the tutor below the material cap when both browser suites share one fixture.
  const added = page.locator('.lh-record').filter({ hasText: followup });
  await added.getByRole('button', { name: 'Удалить' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Удалить', exact: true })
    .click();
  await expect(added).toHaveCount(0);
  await expect(saved).toBeVisible();
});

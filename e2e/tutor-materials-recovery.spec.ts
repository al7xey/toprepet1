import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Uses isolated demo materials');
const capture = process.env.TOPREPET_MATERIALS_CAPTURE;

const title = 'Ш'.repeat(100);
const subject = 'М'.repeat(70);
test.beforeEach(async ({ page }) => {
  await login(page, 'tutor');
  await page.evaluate(({ title, subject }) => {
    const key = 'toprepet-mock-v5';
    const draft = JSON.parse(localStorage.getItem(key)!);
    const id = draft.users.find((u: { id: string }) => u.id === draft.sessionUserId).tutorId;
    draft.learning ??= { materials: {}, records: [], shares: [], ready: {} };
    draft.learning.materials[id] = Array.from({ length: 20 }, (_, i) => ({
      id: 'm-local-' + i, title: i === 0 ? title : 'Материал ' + i,
      subject: i === 0 ? subject : 'Математика',
      body: 'Синтетический текст для проверки в браузере.',
      createdAt: new Date().toISOString(),
    }));
    localStorage.setItem(key, JSON.stringify(draft));
  }, { title, subject });
});

test('произвольная длинная тема не вытягивает кабинет и анкету', async ({ page }) => {
  await page.goto('/tutor/materials');
  const material = page.getByText(title, { exact: true });
  await expect(material).toBeVisible();
  await material.scrollIntoViewIfNeeded();
  if (capture) await page.screenshot({ path: capture + '-long.png' });
  await expectNoHorizontalScroll(page);
  const geometry = await material.evaluate((node) => {
    const field = node.getBoundingClientRect();
    const card = node.closest('.lh-record')!.getBoundingClientRect();
    return field.width <= card.width && node.scrollWidth <= node.clientWidth;
  });
  expect(geometry).toBe(true);

  await page.goto('/teachers/ekaterina-morozova');
  const summary = page.locator('.pf-material summary').filter({ hasText: title });
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(summary.locator('..')).toHaveAttribute('open', '');
  await expectNoHorizontalScroll(page);
});

test('после отказа сохранения фокус переходит к ошибке без потери черновика', async ({ page }) => {
  await page.goto('/tutor/materials');
  const deleteName = 'Удалить материал «Материал 19»';
  await page.getByRole('button', { name: deleteName }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(page.getByRole('button', { name: deleteName })).toHaveCount(0);
  const field = page.getByRole('textbox', { name: 'Название', exact: true });
  const body = page.getByRole('textbox', { name: 'Текст материала' });
  await field.fill('Мой следующий материал');
  await body.fill('Пример решения. https://example.invalid/');
  // The list is refreshed after confirmed removal. Wait for the editable action, rather than pressing a disabled button.
  const submit = page.getByRole('button', { name: 'Добавить в анкету' });
  await expect(submit).toBeEnabled();
  await submit.press('Enter');
  const error = page.getByRole('alert').filter({ hasText: 'Телефоны, ссылки и мессенджеры' });
  await expect(error).toBeVisible();
  if (capture) await page.screenshot({ path: capture + '-error.png' });
  await expect(error.locator('..')).toBeFocused();
  await expect(field).toHaveValue('Мой следующий материал');
  await expect(body).toHaveValue('Пример решения. https://example.invalid/');
});

test('лимит материалов объясняется до отправки и снимается после удаления', async ({ page }) => {
  await page.goto('/tutor/materials');
  await expect(page.getByRole('button', { name: 'Удалить материал «Материал 19»' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Название', exact: true })).toHaveCount(0);
  await expect(page.locator('.wr-material-entry').first()).toBeInViewport();
  if (capture) await page.screenshot({path:capture+'-'+test.info().project.name+'-compact.png'});
  await page.getByText('Черновик нового материала',{exact:true}).click();
  await page.getByRole('textbox', { name: 'Название', exact: true }).fill('Ещё один разбор');
  await page.getByRole('textbox', { name: 'Текст материала' }).fill('Короткий пример.');
  if (capture) await page.screenshot({ path: capture + '-limit.png' });
  await expect(page.getByText('Достигнут лимит в 20 материалов. Удалите один, чтобы добавить новый.', { exact: true })).toBeVisible();
  const submit = page.getByRole('button', { name: 'Добавить в анкету' });
  await expect(submit).toBeDisabled();
  await page.getByRole('button', { name: 'Удалить материал «Материал 19»' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.locator('.lh-record').getByText('Ещё один разбор', { exact: true })).toBeVisible();
});

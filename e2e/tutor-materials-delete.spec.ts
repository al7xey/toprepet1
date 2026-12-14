import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TRD-448: подтверждение называет материал, после удаления фокус не теряется', async ({
  page,
  baseURL,
}) => {
  test.skip(
    !!process.env.E2E_API_URL ||
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),
    'Для удаления последнего материала нужен пустой локальный демо-аккаунт',
  );
  await login(page, 'tutor');
  await page.goto('/tutor/materials');
  const title = page.getByLabel('Название');
  const list = page.locator('.lh-record');
  const first = 'Линейные уравнения';
  const second = 'Дроби: сравнение';
  for (const name of [second, first]) {
    await title.fill(name);
    await page.getByLabel('Предмет').fill('Математика');
    await page
      .getByLabel('Текст материала')
      .fill('Разберём пример, затем решим задачу вместе.');
    await page.getByRole('button', { name: 'Добавить в анкету' }).click();
    await expect(list.filter({ hasText: name })).toBeVisible();
  }
  await title.fill('Черновик');
  const action = list
    .filter({ hasText: first })
    .getByRole('button', { name: /Удалить/ });
  await action.scrollIntoViewIfNeeded();
  await action.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Удалить', exact: true });
  await expect(dialog.getByText(first, { exact: false })).toBeInViewport({
    ratio: 1,
  });
  await expect(
    dialog.getByRole('button', { name: 'Не сейчас' }),
  ).toBeInViewport({ ratio: 1 });
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await expect(dialog).not.toContainText(second);
  await expectNoHorizontalScroll(page);
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  await expect(action).toHaveAccessibleName('Удалить материал «' + first + '»');
  await expect(title).toHaveValue('Черновик');
  await expect(list).toHaveCount(2);
  await action.press('Enter');
  await confirm.press('Enter');
  await expect(list).toHaveCount(1);
  const remaining = page.getByText(second, { exact: true });
  await expect(remaining).toBeFocused();
  await expect(title).toHaveValue('Черновик');
  await expect(remaining).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await page.reload();
  await expect(remaining).toBeVisible();
  await expect(list).toHaveCount(1);
  await list.getByRole('button', { name: /Удалить/ }).press('Enter');
  await expect(dialog).toContainText(second);
  await confirm.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Бесплатные материалы' }),
  ).toBeFocused();
  await expect(list).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Материалов пока нет')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

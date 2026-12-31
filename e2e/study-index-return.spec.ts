import { chooseStudySubject, studySubject } from './study-answers';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Назад из разбора возвращает к прочитанной теме, Tab ведёт к следующей', async ({ page }) => {
  await page.goto('/learn/');
  const links = page.locator('.p-study-index a');
  await links.last().waitFor();
  const index = (await links.count()) - 2;
  const topic = links.nth(index);
  const title = await topic.innerText();
  await topic.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page.goBack();
  await expect(studySubject(page, 'Все предметы')).toHaveAttribute('aria-pressed', 'true');
  await expect(topic).toHaveText(title);
  await expect(topic).toBeFocused();
  await expect(topic).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press('Tab');
  await expect(links.nth(index + 1)).toBeFocused();
  await expectNoHorizontalScroll(page);

  const fresh = await page.context().newPage();
  await fresh.goto('/learn/');
  await expect(fresh.locator('.p-study-index a').last()).toBeVisible();
  await expect(fresh.locator('.p-study-index a:focus')).toHaveCount(0);
  await expect(fresh.getByRole('heading', { name: 'Тестирование', exact: true })).toBeInViewport();
  await fresh.close();
});

test('«Все темы» из прямой ссылки ведёт к предмету, без старого фокуса', async ({ page }) => {
  await page.goto('/learn/math/percent/');
  await page.getByRole('link', { name: 'Все темы', exact: true }).click();
  await expect(studySubject(page, 'Математика')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: 'Линейные уравнения' })).toBeVisible();
  await expect(page.locator('.p-study-index a:focus')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('Экранная стрелка возвращает в общий список и на ту же тему', async ({ page }) => {
  await page.goto('/learn/');
  const links = page.locator('.p-study-index a');
  const topic = links.nth(1);
  const title = await topic.innerText();
  await topic.press('Enter');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Все темы', exact: true }).press('Enter');
  await expect(studySubject(page, 'Все предметы')).toHaveAttribute('aria-pressed', 'true');
  await expect(topic).toHaveText(title);
  await expect(topic).toBeFocused();
  await expect(topic).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press('Tab');
  await expect(links.nth(2)).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('Предметы: только «Применить» меняет выдачу; отмена сохраняет прежний выбор', async ({ page }) => {
  await page.goto('/learn/');
  await chooseStudySubject(page, 'Математика');
  const before = page.url();
  const toolbar = page.getByRole('toolbar', { name: 'Фильтры по предметам' });
  await toolbar.getByRole('button', { name: 'Предмет', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Предметы', exact: true });
  const extra = dialog.getByRole('button', { name: 'Физика', exact: true });
  await extra.click();
  await expect(extra).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(before);
  await expect(studySubject(page, 'Математика')).toHaveAttribute('aria-pressed', 'true');
  await expect(studySubject(page, 'Физика')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('region', { name: 'Математика', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Физика', exact: true })).toHaveCount(0);
});

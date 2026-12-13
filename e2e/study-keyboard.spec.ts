import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  test(`TRD-302 TRD-312 TRD-320 TRD-323 TRD-325 TRD-327 TRD-330: гость видит результат и повтор с клавиатуры, ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Размер окна задаёт сценарий');
    await page.setViewportSize({ width, height });
    await page.goto('/learn/');
    const subject = page.getByLabel('Предмет', { exact: true });
    await subject.selectOption('Математика');
    await page.getByRole('link', { name: 'Проценты от числа' }).click();
    const question = page.getByRole('group', { name: 'Сколько составляют 20% от 150?' });
    await expect(question).toBeVisible();
    await page.reload();
    await expect(question).toBeVisible();
    const choices = question.getByRole('radio');
    await choices.first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(choices.nth(1)).toBeChecked();
    await page.keyboard.press('Tab');
    const check = page.getByRole('button', { name: 'Проверить', exact: true });
    await expect(check).toBeFocused();
    await page.keyboard.press('Enter');
    const score = page.locator('.p-study-score');
    await expect(score).toHaveText('Верных ответов: 0 из 1');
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
    await expect(page.getByText(/Правильный ответ: 30/)).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press('Enter');
    await expect(choices.first()).toBeFocused();
    await expect(question.locator('input:checked')).toHaveCount(0);
    await expect(check).toBeDisabled();
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(score).toHaveText('Верных ответов: 1 из 1');
    await expect(repeat).toBeInViewport({ ratio: 0.99 });
    await expectNoHorizontalScroll(page);

    await page.getByRole('link', { name: 'Все темы', exact: true }).click();
    await expect(subject).toHaveValue('Математика');
    await page.getByRole('link', { name: 'Линейные уравнения' }).click();
    await expect(page.locator('.p-study-score')).toHaveText('Осталось ответить: 1 из 1');
    await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
    await expect(page).toHaveURL(/\/teachers\/?\?/);
    expect([...new URL(page.url()).searchParams]).toEqual([['subject', 'Математика']]);
    await expect(page.getByText('Анна Соколова').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

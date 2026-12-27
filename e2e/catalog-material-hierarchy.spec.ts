import { expect, test, type Locator } from '@playwright/test';

// Compare the actual composited border paint, not a component class or CSS variable.
// A quiet translucent neutral edge and visible light glass face work together.
// The owner rejected the darker material: a zero/white edge still loses the silhouette.
async function expectNeutralEdge(el: Locator) {
  await expect.poll(() => el.evaluate((node) => {
    const css = getComputedStyle(node);
    const [r, g, b, a = 1] = (css.borderTopColor.match(/[\d.]+/g) ?? []).map(Number);
    return css.borderTopStyle !== 'none' && parseFloat(css.borderTopWidth) > 0
      && Math.max(r, g, b) - Math.min(r, g, b) < 30
      && a >= 0.06 && a <= 0.18
      && 255 - ((r + g + b) / 3 * a + 255 * (1 - a)) > 12
      && /linear-gradient\(.*rgba\(/.test(css.backgroundImage);
  })).toBe(true);
}

test('карточки и кнопка рейтинга различимы до наведения; рейтинг ведет к отзывам', async ({ page }) => {
  await page.goto('/teachers/');
  const cards = page.locator('a.tutor-card');
  await expect(cards.nth(1)).toBeVisible();
  await expectNeutralEdge(cards.first());
  await expectNeutralEdge(cards.nth(1));
  await cards.filter({ hasText: /[1-9] отзыв/ }).first().click();
  const rating = page.getByRole('button', { name: /^Отзывы:/ });
  await expectNeutralEdge(rating);
  await rating.click();
  await expect(page.locator('#profile-reviews')).toBeFocused();
});

test('выбранные предметы отличаются от доступных в полном списке; примененный фильтр снимается', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
  await page.getByRole('button', { name: 'Математика', exact: true }).click();
  await page.getByRole('button', { name: 'Все предметы', exact: true }).click();
  const row = page.locator('label.trh-subject-choice');
  const math = row.filter({ hasText: 'Математика' });
  await expect(math.getByRole('checkbox')).toBeChecked();
  const other = row.filter({ has: page.locator('input:not(:checked)') }).first();
  await expectNeutralEdge(other.locator('.trh-subject-check'));
  await expect.poll(async () => {
    const weight = (el: Locator) => el.locator('span').first().evaluate(n => Number(getComputedStyle(n).fontWeight));
    return await weight(math) > await weight(other);
  }).toBe(true);
  await page.getByRole('button', { name: 'Назад к фильтрам' }).click();
  await page.getByRole('button', { name: 'Применить', exact: true }).click();
  const applied = page.locator('.trh-applied-filter').filter({ hasText: 'Математика' });
  await expectNeutralEdge(applied);
  await applied.getByRole('button').click();
  await expect(applied).toHaveCount(0);
});

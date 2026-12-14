import { expect, test } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TRD-426: после ошибки отзыва фокус у поля, звёзды не сжимаются при выборе', async ({
  page,
  baseURL,
}, info) => {
  test.skip(
    !!process.env.E2E_API_URL ||
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),
    'Для отзыва нужен отдельный демонстрационный урок',
  );
  // В штатном мобильном проекте проверяем минимальную ширину.
  if (info.project.name === 'phone')
    await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 'student');
  await page.goto('/me/lessons/l-4/review');
  const submit = page.getByRole('button', { name: 'Отправить отзыв' });
  const stars = page.getByRole('radio');
  const message = page.getByText('Поставьте оценку', { exact: true });
  const field = page.getByLabel('Ваш отзыв');
  const draft = 'Помогли понять';
  await field.fill(draft);
  await submit.evaluate((el) =>
    el.scrollIntoView({ block: 'center', behavior: 'instant' }),
  );
  await submit.press('Enter');
  await expect(stars.first()).toBeFocused();
  await expect(stars.first()).toHaveAccessibleDescription('Поставьте оценку');
  await expect(message).toBeInViewport({ ratio: 1 });
  await expect(field).toHaveValue(draft);
  await page.evaluate(() => document.fonts.ready);
  await expect(stars).toHaveCount(5);
  const word = page.locator('.trk-rating-word');
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press(i === 0 ? 'Space' : 'ArrowRight');
    await expect(stars.nth(i)).toBeChecked();
    await expect(stars.nth(i)).toHaveAccessibleDescription('');
    await expect(word).not.toBeEmpty();
    const sizes = await page
      .locator('.trk-rating-star')
      .evaluateAll((elements) =>
        elements.map((el) => el.getBoundingClientRect()),
      );
    expect(
      sizes.every(
        (box) => box.width >= 44 && box.height >= 44 && box.y === sizes[0].y,
      ),
    ).toBe(true);
    expect(
      await word.evaluate(
        (el) =>
          el.getBoundingClientRect().height <=
          Math.ceil(parseFloat(getComputedStyle(el).lineHeight)),
      ),
    ).toBe(true);
    await expectNoHorizontalScroll(page);
  }
  await submit.press('Enter');
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(
    'Напишите хотя бы 20 символов',
  );
  await expect(
    page.getByText('Напишите хотя бы 20 символов', { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expect(field).toHaveValue(draft);
  await expect(stars.last()).toBeChecked();
  await field.fill('Я научилась находить корни уравнения на уроке.');
  await submit.press('Enter');
  const saved = page.getByText('Спасибо за отзыв! Сейчас он ждёт проверки.');
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(saved).toBeVisible();
  await expectNoHorizontalScroll(page);
});

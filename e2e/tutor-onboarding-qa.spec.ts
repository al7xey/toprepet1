import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('анкета: поле ошибки, заголовок нового шага и сохранённый черновик', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  const headline = page.getByLabel('Коротко о вас');
  await headline.fill('');
  await next.click();
  await expect(headline).toBeFocused();
  await expect(headline).toBeInViewport();
  await expect(headline).toHaveAttribute('aria-invalid', 'true');
  await expectNoHorizontalScroll(page);
  const title = 'Объясняю математику на примерах из жизни';
  await headline.fill(title);
  await next.click();
  const heading = page.getByRole('heading', { name: 'Что и как вы преподаёте' });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expectNoHorizontalScroll(page);
  await page.goBack();
  await expect(headline).toHaveValue(title);
  await page.reload();
  await expect(headline).toHaveValue(title);
});

test('анкета: замена длительности знакомства не выключает его без согласия', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=3');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  const toggle = page.getByRole('switch', { name: /Бесплатное знакомство/ });
  const label = page.getByText('Бесплатное знакомство', { exact: true });
  const minutes = page.getByLabel('Длительность знакомства, минут');
  if (!(await toggle.isChecked())) await label.click();
  await minutes.focus();
  // Видимость в пределах экрана недостаточна: закреплённое меню может перехватывать касание.
  await expect.poll(() => minutes.evaluate((input) => {
    const rect = input.getBoundingClientRect();
    return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === input;
  })).toBe(true);
  for (const invalid of ['', '0', '-1', '4', '61']) {
    await minutes.fill(invalid);
    await expect(toggle).toBeChecked();
    await next.click();
    await expect(minutes).toBeFocused();
    await expect(minutes).toHaveAttribute('aria-invalid', 'true');
    await expect(minutes).toBeInViewport();
    await expectNoHorizontalScroll(page);
  }
  await minutes.fill('30');
  await next.click();
  await expect(page.getByRole('heading', { name: 'Когда вы свободны' })).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.goBack();
  await expect(minutes).toHaveValue('30');
  await page.reload();
  await expect(minutes).toHaveValue('30');
  await label.click();
  await expect(minutes).toHaveCount(0);
  await next.click();
  await expect(page).toHaveURL(/step=4/);
  await page.goBack();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await expect(minutes).toHaveCount(0);
});

test('анкета: изменение другого шага не сохраняет незавершённую цену и знакомство', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=3');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  const price = page.getByLabel('Цена за урок, ₽');
  const minutes = page.getByLabel('Длительность знакомства, минут');
  const oldPrice = await price.inputValue();
  const oldMinutes = await minutes.inputValue();
  await price.fill('');
  await minutes.fill('');
  await next.click();
  await expect(price).toBeFocused();
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Что и как вы преподаёте' })).toBeVisible();
  await next.click();
  await expect(page.getByRole('button', { name: 'Дошкольники' })).toBeFocused();
  await page.getByRole('button', { name: '5–9 класс' }).click();
  await page.getByLabel('Опыт преподавания').selectOption({ label: '3–5 лет' });
  await next.click();
  await expect(page).toHaveURL(/step=3/);
  await page.reload();
  await expect(price).toHaveValue(oldPrice);
  await expect(minutes).toHaveValue(oldMinutes);
});

test('анкета: при ошибке расписания фокус на неверном времени, а не в конце формы', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=4');
  const end = page.getByLabel('Понедельник, конец').first();
  const valid = await end.inputValue();
  await end.selectOption('05:00');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  await next.click();
  await expect(end).toBeFocused();
  await expect(end).toBeInViewport();
  await expect(page.getByRole('alert')).toBeInViewport();
  await expect(page.getByRole('alert')).toContainText('время «до» должно быть позже');
  await expectNoHorizontalScroll(page);
  await end.selectOption(valid);
  await expect(page.getByText('время «до» должно быть позже')).toHaveCount(0);
  await next.click();
  await expect(page.getByRole('heading', { name: 'Документы и публикация' })).toBeFocused();
});

test('анкета: возврат к описанию не удаляет сохранённые предметы и темы', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=2');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const next = button('Дальше');
  const selected = page.locator('[data-group="subjects"] button[aria-pressed="true"]');
  const math = button('Математика');
  await expect(math).toBeVisible();
  if (await math.getAttribute('aria-pressed') !== 'true') await math.click();
  const topic = page.getByRole('button', { name: /Проценты от числа/ });
  await topic.click();
  await button('5–9 класс').click();
  await page.getByLabel('Опыт преподавания').selectOption({ label: '3–5 лет' });
  await next.click();
  await expect(page).toHaveURL(/step=3/);
  await button('Назад').click();
  await expect(topic).toHaveAttribute('aria-pressed', 'true');
  const originalSubjects = await selected.allTextContents();
  for (const _ of originalSubjects) await selected.first().click();
  await next.click();
  await expect(page.getByText('Выберите хотя бы один предмет')).toBeVisible();
  await button('Назад').click();
  const headline = 'Математика для школьников и взрослых';
  await page.getByLabel('Коротко о вас').fill(headline);
  await next.click();
  await expect(page).toHaveURL(/step=2/);
  await expect(selected).toHaveCount(0);
  await page.reload();
  await expect(selected).toHaveText(originalSubjects);
  await expect(topic).toHaveAttribute('aria-pressed', 'true');
  await expectNoHorizontalScroll(page);
  await button('Назад').click();
  await expect(page.getByLabel('Коротко о вас')).toHaveValue(headline);
});

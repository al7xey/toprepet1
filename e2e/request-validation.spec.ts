import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('первая ошибка ведёт к предмету, затем к ещё пустому описанию', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/requests/new');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Студент').click();
  await button('Домашние задания').click();
  await button('Опубликовать').click();
  const error = page.getByText('Выберите хотя бы один предмет');
  await expect(error).toBeInViewport();
  await expect(button('Математика')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(error).toHaveCount(0);
  for (const choice of ['Математика', 'Студент', 'Домашние задания'])
    await expect(button(choice)).toHaveAttribute('aria-pressed', 'true');
  for (const chip of await page.locator('.trk-wizard .opt').all()) {
    // WebKit exposes pre-zoom DOMRects (43.987 for a 44px layout token at
    // desktop 112%); test the real viewport touch target in both engines.
    const box = await chip.boundingBox();
    const bounds = await chip.locator('xpath=ancestor::fieldset[1]').boundingBox();
    expect(box).toBeTruthy(); expect(bounds).toBeTruthy();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.x).toBeGreaterThanOrEqual(bounds!.x - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
  }
  await button('Опубликовать').click();
  await expect(page.getByLabel('Описание задачи')).toBeFocused();
  await expect(page.getByText('Опишите задачу')).toBeInViewport();
  await expect(button('Будни утром')).toHaveAttribute('aria-pressed','false');
});

test('прямой вход по старой ссылке: уровень обязателен, ошибка строгого бюджета ведёт к длительности', async ({page}) => {
  await login(page, 'student');
  await page.goto('/me/requests/new?step=2');
  const button = (name: string) => page.getByRole('button', {name, exact:true});
  await button('Математика').press('Enter');
  await button('Опубликовать').click();
  await expect(button('Дошкольник')).toBeFocused();
  await expect(page.getByText('Укажите, кто будет заниматься')).toBeInViewport();
  await button('Студент').press('Enter');
  await page.getByLabel('Описание задачи').fill('Нужны занятия по математике.');
  await page.getByLabel('До, ₽', {exact:true}).fill('1500');
  await page.getByRole('button',{name:/Строго до/}).click();
  await button('Опубликовать').click();
  const duration = page.getByRole('combobox', {name:'Длительность урока для бюджета'});
  await expect(duration).toBeFocused();
  if (process.env.UX_EVIDENCE) await page.screenshot({path: process.env.UX_EVIDENCE + '/strict-budget-' + test.info().project.name + '.png'});
  await expect(duration).toHaveAccessibleDescription('Выберите длительность для строгого бюджета');
  await duration.selectOption('45');
  await expect(page.getByText('Выберите длительность для строгого бюджета')).toHaveCount(0);
  await page.reload();
  await expect(duration).toHaveValue('45');
  await expect(page.getByRole('button',{name:/Строго до/})).toHaveAttribute('aria-pressed','true');
});

test('сохранённый черновик открывается по старой ссылке без потери полей', async ({ page }) => {
  await login(page, 'student');
  await page.evaluate(() => sessionStorage.setItem('toprepet-request-draft', JSON.stringify({
    picked: ['Математика'], level: 'Студент', goals: [], custom: '', customGoal: '',
    budget: [null, null], schedule: ['Выходные'], description: 'Повторить уравнения',
  })));
  await page.goto('/me/requests/new?step=2');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Математика')).toHaveAttribute('aria-pressed', 'true');
  await button('Домашние задания').press('Enter');
  await expect(button('Выходные')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByLabel('Описание задачи')).toHaveValue('Повторить уравнения');
  await expect(button('Выходные')).toHaveAttribute('aria-pressed', 'true');
});

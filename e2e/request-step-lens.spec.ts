import { expect, test } from '@playwright/test';

test('название заявки по центру, линза следует за проверенным шагом и возвратом', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Создать заявку/ }).first().click();
  const wizard = page.locator('.p-request-wizard');
  const progress = wizard.getByRole('list', { name: 'Шаги заявки' });
  const button = (name: string) => wizard.getByRole('button', { name, exact: true });
  const measure = async (step: number) => {
    await expect(progress.locator('[aria-current="step"]')).toHaveText(step === 1 ? /Предмет и цель/ : /Время и бюджет/);
    const geometry = await wizard.evaluate(el => {
      const row = el.querySelector('.trk-pagehead-row')!.getBoundingClientRect();
      const title = el.querySelector('h1')!;
      const range = document.createRange();
      range.selectNodeContents(title);
      const text = range.getBoundingClientRect();
      const rail = el.querySelector<HTMLElement>('.p-request-progress')!;
      const lens = getComputedStyle(rail, '::before');
      const current = rail.querySelector('[aria-current="step"]')!.getBoundingClientRect();
      const bounds = rail.getBoundingClientRect();
      // The desktop shell scales CSS pixels; compare all geometry in viewport pixels.
      const scale = bounds.width / rail.offsetWidth;
      const offset = new DOMMatrix(lens.transform === 'none' ? undefined : lens.transform).m41;
      const x = bounds.left + (parseFloat(lens.left) + offset) * scale;
      return {
        centered: Math.abs((text.left + text.right - row.left - row.right) / 2),
        lensError: Math.max(Math.abs(x - current.left), Math.abs(x + parseFloat(lens.width) * scale - current.right)),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(geometry.centered).toBeLessThan(2);
    expect(geometry.overflow).toBeLessThanOrEqual(1);
    expect(geometry.lensError).toBeLessThan(2);
  };
  await measure(1);
  await button('Дальше').click();
  await measure(1);
  for (const name of ['Математика', '5–9 класс', 'Домашние задания']) await button(name).click();
  await button('Дальше').click();
  await measure(2);
  await button('Назад').click();
  await measure(1);
  await expect(button('Математика')).toHaveAttribute('aria-pressed', 'true');
});

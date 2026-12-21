import { expect, test } from '@playwright/test';

for (const viewport of [{ width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
  test(`мастер заявки ${viewport.width}px: оба возврата слева, основное действие справа`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Десктопные размеры заданы явно');
    await page.setViewportSize(viewport);
    await page.goto('/me/requests/new');
    const wizard = page.locator('.p-request-wizard');
    for (const name of ['Математика', '5–9 класс', 'Домашние задания']) {
      await wizard.getByRole('button', { name, exact: true }).click();
    }
    await wizard.getByRole('button', { name: 'Дальше', exact: true }).click();
    await expect(wizard.getByRole('heading', { name: 'Расскажите подробнее', exact: true })).toBeVisible();

    const header = wizard.getByRole('link', { name: 'На главную', exact: true });
    const back = wizard.getByRole('button', { name: 'Назад', exact: true });
    const next = wizard.getByRole('button', { name: 'Войти и опубликовать', exact: true });
    for (const control of [header, back]) {
      await expect(control).toBeVisible();
      const left = await control.evaluate(el => el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left);
      expect(Math.abs(left), 'возврат начинается на левом крае своего ряда').toBeLessThan(2);
    }
    const right = await next.evaluate(el => el.parentElement!.getBoundingClientRect().right - el.getBoundingClientRect().right);
    expect(Math.abs(right), 'основное действие остаётся на правом крае').toBeLessThan(2);

    await wizard.getByRole('button', { name: 'Будни вечером', exact: true }).click();
    const description = wizard.getByRole('textbox', { name: 'Описание задачи', exact: true });
    await description.fill('Локальный проверочный черновик.');
    await back.press('Enter');
    await expect(wizard.getByRole('heading', { name: 'Какая помощь нужна', exact: true })).toBeFocused();
    await expect(wizard.getByRole('button', { name: 'Математика', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await wizard.getByRole('button', { name: 'Дальше', exact: true }).click();
    await expect(description).toHaveValue('Локальный проверочный черновик.');
  });
}

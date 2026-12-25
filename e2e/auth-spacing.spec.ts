import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

async function inPlace(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeInViewport({ ratio: 1 });
  // Playwright's physical viewport coordinates are consistent under CSS
  // zoom. WebKit DOMRects use layout coordinates, but elementFromPoint
  // expects physical coordinates just like Chromium.
  const box = (await control.boundingBox())!;
  expect(await control.evaluate((element, center) => {
    return element.contains(document.elementFromPoint(center.x, center.y));
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 }), 'середина элемента не перекрыта').toBe(true);
  await control.click({ trial: true });
}

function form(page: Page) {
  return page.locator('.trk-auth-card');
}

test('Вход с главной: короткое окно, проверка полей, видимая серверная ошибка', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Используем демо для отправки отклонённого входа');
  await page.goto('/');
  await page.getByRole('link', { name: 'Войти', exact: true }).filter({ visible: true }).first().click();
  const submit = form(page).getByRole('button', { name: 'Войти', exact: true });
  const email = form(page).getByLabel('Почта', { exact: true });
  const password = form(page).getByLabel('Пароль', { exact: true });
  await expect(submit).toBeVisible();
  expect((await password.boundingBox())!.y).toBeGreaterThan((await email.boundingBox())!.y + (await email.boundingBox())!.height);
  await inPlace(submit);
  await submit.click();
  await expect(email).toBeFocused();
  await expect(form(page).getByText('Введите почту, например name@mail.ru', { exact: true })).toBeInViewport();
  await email.fill('unknown-local-auth@example.invalid');
  await password.fill('Synthetic-wrong-password-71!');
  await submit.click();
  const error = form(page).getByRole('alert');
  await expect(error).toContainText('Неверная почта или пароль');
  await expect(error).toBeInViewport();
  await expect(form(page).locator('.p-auth-submission-error')).toBeFocused();
  await inPlace(submit);
  await expectNoHorizontalScroll(page);
});

test('Регистрация обеих ролей: кнопки и реальные точки клика не накладываются', async ({ page }) => {
  await page.goto('/signup');
  const roleStudent = form(page).getByRole('tab', { name: 'Хочу учиться' });
  const roleTutor = form(page).getByRole('tab', { name: 'Хочу преподавать' });
  const email = form(page).getByLabel('Почта', { exact: true });
  const name = form(page).getByLabel('Имя', { exact: true });
  const eye = form(page).getByRole('button', { name: 'Показать пароль' }).first();
  const submit = form(page).getByRole('button', { name: 'Создать аккаунт' });
  await inPlace(roleStudent);
  await inPlace(roleTutor);
  await roleTutor.click();
  await expect(roleTutor).toHaveAttribute('aria-selected', 'true');
  await roleStudent.click();
  await expect(roleStudent).toHaveAttribute('aria-selected', 'true');
  await expectNoHorizontalScroll(page);
  const a = (await name.boundingBox())!, b = (await email.boundingBox())!;
  expect(b.y).toBeGreaterThan(a.y + a.height);
  expect(b.x).toBeCloseTo(a.x, 0);
  await inPlace(eye);
  expect((await eye.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const terms = form(page).getByRole('link', { name: 'Читать правила регистрации', exact: true });
  await inPlace(terms);
  expect((await terms.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await inPlace(submit);
  await submit.click();
  await expect(name).toBeFocused();
  await expect(form(page).getByText('Введите имя', { exact: true })).toBeInViewport();
  await expectNoHorizontalScroll(page);
});

test('Сброс: длинная почта не перекрывает кнопки, изменение возвращает к полю', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Письма в этой проверке не отправляются');
  await page.goto('/reset-password');
  const address = form(page).getByLabel('Почта', { exact: true });
  const email = 'extended-identifier'.repeat(5) + '@example.invalid';
  await address.fill(email);
  await form(page).getByRole('button', { name: 'Отправить ссылку' }).click();
  await expect(form(page).getByText(email, { exact: true })).toBeVisible();
  await expect(form(page).getByRole('heading', { name: 'Проверьте почту' })).toBeFocused();
  const back = form(page).getByRole('link', { name: 'Вернуться ко входу', exact: true });
  const edit = form(page).getByRole('button', { name: 'Изменить почту', exact: true });
  await inPlace(back);
  await inPlace(edit);
  const backBox = (await back.boundingBox())!;
  const editBox = (await edit.boundingBox())!;
  expect(backBox.height).toBeGreaterThanOrEqual(44);
  expect(editBox.height).toBeGreaterThanOrEqual(44);
  if (page.viewportSize()!.width >= 390) {
    expect(backBox.y).toBeCloseTo(editBox.y, 0);
    expect(backBox.x + backBox.width).toBeLessThan(editBox.x);
    expect(backBox.width).toBeGreaterThan(editBox.width);
  }
  await edit.click();
  await expect(address).toBeFocused();
  await expect(address).toHaveValue(email);
  await expectNoHorizontalScroll(page);
});

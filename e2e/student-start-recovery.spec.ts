import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

const api = process.env.E2E_API_URL;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;
const password = 'Synthetic-local-signup-81!';
const subject = 'ПроектированиеИнтеллектуальныхИнформационныхСистемАлгоритмы';
const goal = 'Подтянуть школьную программу';
test.use({ serviceWorkers: 'block', ...(process.env.E2E_NEW_BROWSER === 'webkit' ? { browserName: 'webkit' } : {}) });

test.beforeEach(async ({ baseURL, context }) => {
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только изолированный Django с синтетическими аккаунтами');
  // Leave local scripts, styles and fonts on the normal network path; block every external origin.
  await context.route((url) => ![baseURL, api].includes(url.origin), (route) => route.abort());
});

async function fillSignup(page: Page, email: string) {
  await page.goto('/signup');
  await page.getByLabel('Имя', { exact: true }).fill('Проверка настроек ученика');
  await page.getByLabel('Почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByLabel('Повторите пароль', { exact: true }).fill(password);
  await page.getByText('Принимаю правила регистрации', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Принимаю правила регистрации' })).toBeChecked();
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const signup = (page: Page) => button(page, 'Создать аккаунт');

async function seedStudent(request: APIRequestContext, origin: string, email: string) {
  const response = await request.post(api + '/auth/signup', {
    headers: { Origin: origin },
    data: { email, password, name: 'Проверка настроек ученика', role: 'student', termsVersion: SIGNUP_TERMS_VERSION },
  });
  expect(response.status()).toBe(201);
}

async function openOnboarding(page: Page, origin: string) {
  await seedStudent(page.request, origin, `start-ui-${randomUUID()}@example.invalid`);
  await page.goto('/onboarding');
  await expect(page.getByRole('heading', { name: 'Для кого занятия?' })).toBeVisible();
}

async function chipIsReadable(chip: Locator) {
  await expect(chip).toBeVisible();
  expect(await chip.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const card = element.closest('.trk-auth-card')!.getBoundingClientRect();
    const label = document.createRange();
    label.selectNodeContents(element);
    const textFits = Array.from(label.getClientRects()).every((part) => part.left >= rect.left - 1 && part.right <= rect.right + 1);
    return rect.left >= card.left && rect.right <= card.right && rect.height >= 44 && textFits;
  })).toBe(true);
}

async function expectVisibleFeedback(message: Locator) {
  await expect(message.locator('..')).toBeFocused();
  // WPE occasionally reports an outdated IntersectionObserver ratio for a focus scroll.
  // Check the actual geometry and hit target, including the fixed header.
  await expect.poll(() => message.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const header = document.querySelector('.trh-public-nav .hdr')?.getBoundingClientRect().bottom ?? 0;
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return r.top >= Math.max(0, header) && r.bottom <= innerHeight && el.contains(hit);
  })).toBe(true);
}

test('ответ регистрации 409 виден под формой и получает фокус без сброса введённых данных', async ({ request, baseURL, page }) => {
  const email = `exists-start-${randomUUID()}@example.invalid`;
  await seedStudent(request, baseURL!, email);
  await fillSignup(page, email);
  const failed = page.waitForResponse((response) => response.url() === api + '/auth/signup' && response.request().method() === 'POST');
  await signup(page).press('Enter');
  expect((await failed).status()).toBe(409);
  const message = page.getByRole('alert').filter({ hasText: 'Аккаунт с этой почтой уже есть' });
  await expectVisibleFeedback(message);
  await expect(page.getByLabel('Почта', { exact: true })).toHaveValue(email);
  await expect(page.getByLabel('Пароль', { exact: true })).toHaveValue(password);
  await expect(page.getByRole('checkbox', { name: 'Принимаю правила регистрации' })).toBeChecked();
  await expect(signup(page)).toBeEnabled();
  await page.keyboard.press('Tab');
  await expect(signup(page)).toBeFocused();
  await page.getByLabel('Почта', { exact: true }).fill(`fixed-start-${randomUUID()}@example.invalid`);
  await signup(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'Для кого занятия?' })).toBeVisible();
});

test('штатная цель и длинное название предмета помещаются в карточку целиком', async ({ baseURL, page }) => {
  await openOnboarding(page, baseURL!);
  await button(page, 'Дальше').press('Enter');
  const custom = page.getByRole('textbox', { name: 'Другой предмет' });
  await custom.fill(subject);
  await custom.press('Enter');
  const chosen = button(page, subject);
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  await chipIsReadable(chosen);
  await button(page, 'Дальше').press('Enter');
  await chipIsReadable(button(page, goal));
});

test('сбой сохранения настроек переводит к понятной ошибке, повтор сохраняет выбор', async ({ baseURL, page }) => {
  await openOnboarding(page, baseURL!);
  await page.getByRole('tab', { name: 'Для себя' }).press('Enter');
  await button(page, 'Дальше').press('Enter');
  await button(page, 'Математика').press('Enter');
  await button(page, 'Дальше').press('Enter');
  await button(page, goal).press('Enter');
  const finish = button(page, 'Готово');
  await page.route(api + '/me/onboarding', (route) => route.abort('failed'));
  await finish.press('Enter');
  const error = page.getByRole('alert').filter({ hasText: 'Не удалось завершить настройку' });
  await expectVisibleFeedback(error);
  await expect(button(page, goal)).toHaveAttribute('aria-pressed', 'true');
  await page.unroute(api + '/me/onboarding');
  const saved = page.waitForResponse((response) => response.url() === api + '/me/onboarding' && response.request().method() === 'POST');
  await finish.press('Enter');
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toEqual({ forWhom: 'Для себя', subjects: ['Математика'], goal });
  await expect(page).toHaveURL(/\/teachers\/?$/);
});

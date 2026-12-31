import { expect, test } from '@playwright/test';
import {expectProfileScheduleOpen} from './helpers';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.beforeEach(async ({ baseURL, context }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Использует только демо-восстановление');
  const origin = new URL(baseURL!).origin;
  test.skip(!/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin), 'Только локальный стенд');
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
});

const next = '/me/lessons/l-1?kind=regular#schedule';
const emailError = 'Введите корректную почту';
const returnHref = '/login?next=' + encodeURIComponent(next);
const resetHref = '/reset-password?next=' + encodeURIComponent(next);

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`Восстановление доступа · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });

    test('ошибка, подтверждение и правка почты не теряют фокус и исходный маршрут', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размер окна задаёт сценарий');
      await page.goto(returnHref);
      const forgot = page.getByRole('link', { name: 'Забыли пароль?', exact: true });
      await expect(forgot).toHaveAttribute('href', resetHref);
      await forgot.press('Enter');
      await expect(page.getByRole('link', { name: 'Вернуться ко входу', exact: true })).toHaveAttribute('href', returnHref);

      const email = page.getByLabel('Почта', { exact: true });
      const action = page.getByRole('button', { name: 'Отправить ссылку', exact: true });
      await email.fill('не-почта');
      await action.press('Enter');
      await expect(email).toBeFocused();
      await expect(email).toHaveAttribute('aria-invalid', 'true');
      await expect(email).toHaveAccessibleDescription(emailError);
      await expect(page.getByText(emailError, { exact: true })).toBeInViewport({ ratio: 1 });
      await email.fill('olga@mail.ru');
      await expect(page.getByText(emailError, { exact: true })).toHaveCount(0);
      await expect(email).not.toHaveAttribute('aria-invalid');
      await action.press('Enter');

      const title = page.getByRole('heading', { name: 'Проверьте почту', exact: true, level: 2 });
      await expect(title).toBeFocused();
      await expect(title).toBeInViewport({ ratio: 1 });
      const notice = page.getByRole('region', { name: 'Проверьте почту', exact: true });
      await expect(notice.getByText('olga@mail.ru', { exact: true })).toBeVisible();
      await expect(notice).toContainText('Если этот адрес привязан к аккаунту');
      const back = notice.getByRole('link', { name: 'Вернуться ко входу', exact: true });
      await expect(back).toHaveAttribute('href', returnHref);
      await expect(back).toHaveCSS('text-decoration-line', 'underline');
      await expect(page.locator('header a[href="/login"]:visible')).toHaveCount(0);
      expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Tab');
      await expect(back).toBeFocused();
      await notice.getByRole('button', { name: 'Изменить почту', exact: true }).press('Enter');
      await expect(email).toBeFocused();
      await expect(email).toHaveValue('olga@mail.ru');
      await expectNoHorizontalScroll(page);
    });

    test('ошибка нового пароля фокусируется и исчезает при редактировании', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размер окна задаёт сценарий');
      await page.goto(resetHref + '&token=demo');
      const password = page.getByLabel('Новый пароль', { exact: true });
      await page.getByRole('button', { name: 'Сохранить пароль', exact: true }).press('Enter');
      await expect(password).toBeFocused();
      await expect(password).toHaveAccessibleDescription('Введите пароль');
      await expect(page.getByText('Введите пароль', { exact: true })).toBeInViewport({ ratio: 1 });
      await password.fill('Local-demo-password-73!');
      await expect(password).not.toHaveAttribute('aria-invalid');
      await expect(page.getByText('Введите пароль', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Запросить новую ссылку', exact: true })).toHaveAttribute('href', resetHref);
      await expectNoHorizontalScroll(page);
    });
  });
}

test('от восстановления нельзя уйти на внешний адрес через next', async ({ page }) => {
  await page.goto('/login?next=' + encodeURIComponent('https://outside.example.invalid/'));
  const forgot = page.getByRole('link', { name: 'Забыли пароль?', exact: true });
  await expect(forgot).toHaveAttribute('href', '/reset-password');
  await page.goto('/reset-password?next=' + encodeURIComponent('//outside.example.invalid/'));
  await expect(page.getByRole('link', { name: 'Вернуться ко входу', exact: true })).toHaveAttribute('href', '/login');
});

test('после возврата со сброса вход сохраняет контекст начатой записи', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Сценарий использует настольную ссылку возврата');
  await page.goto('/teachers/?subject=Химия&priceMax=2000&intro=1&sort=price_asc');
  const catalogue = page.url();
  const card = page.locator('a.tc[data-tutor-id="mikhail-orlov"]');
  await expect(page.getByRole('region', { name: 'Преподаватели', exact: true })).toHaveAttribute('aria-busy', 'false');
  await card.press('Enter');
  await expectProfileScheduleOpen(page);
  await page.getByRole('link', { name: 'Записаться на урок', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  const bookingNext = new URL(page.url()).searchParams.get('next');
  await page.getByRole('link', { name: 'Забыли пароль?', exact: true }).click();
  await page.getByRole('link', { name: 'Вернуться ко входу', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('next')).toBe(bookingNext);
  await expect(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible();
  await page.getByLabel('Почта', { exact: true }).fill('olga@mail.ru');
  await page.getByLabel('Пароль', { exact: true }).fill('demo');
  await page.locator('main form button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Запись на урок', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('subject')).toBe('Химия');
  await page.getByRole('link', { name: 'К анкете', exact: true }).click();
  await page.getByRole('link', { name: 'Все преподаватели', exact: true }).click();
  await expect(page).toHaveURL(catalogue);
  await expect(card).toBeFocused();
});

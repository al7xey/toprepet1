import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.beforeEach(async ({ baseURL, context }) => {
  const origin = new URL(baseURL!).origin;
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin), 'Только локальная демоверсия');
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
});

const destination = '/me/lessons/l-1?kind=regular#schedule';
const search = '?next=' + encodeURIComponent(destination);

async function expectInlineLink(link: Locator, href: string) {
  await expect(link).toHaveAttribute('href', href);
  await expect(link).not.toHaveClass(/\bbtn\b/);
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  await expect(link).toHaveCSS('background-image', 'none');
  await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(link).toHaveCSS('box-shadow', 'none');
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
}

for (const state of [
  { id: 'login', path: '/login', main: 'Войти', actions: [['Забыли пароль?', '/reset-password'], ['Зарегистрироваться', '/signup']] },
  { id: 'signup', path: '/signup', main: 'Создать аккаунт', actions: [['Войти', '/login']] },
  { id: 'reset-request', path: '/reset-password', main: 'Отправить ссылку', actions: [['Вернуться ко входу', '/login']] },
  { id: 'reset-new', path: '/reset-password', main: 'Сохранить пароль', actions: [['Запросить новую ссылку', '/reset-password']] },
] as const) {
  test(`Действия формы: ${state.id}`, async ({ page }, info) => {
    const route = state.path + search + (state.id === 'reset-new' ? '&token=demo' : '');
    await page.goto(route);
    const card = page.locator('.trk-auth-card');
    const primary = card.getByRole('button', { name: state.main, exact: true });
    await expect(primary).toBeEnabled({ timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    const proof = process.env.TOPREPET_AUTH_SECONDARY_PROOF;
    if (proof) await page.screenshot({path: `${proof}-${info.project.name}-${state.id}.png`, fullPage: true, animations: 'disabled'});
    await expect(card.locator('.btn-primary')).toHaveCount(1);
    await expect(primary).toHaveClass(/\bbtn-primary\b/);
    for (const [label, target] of state.actions) {
      await expectInlineLink(card.getByRole('link', { name: label, exact: true }), target + search);
    }
    await expectNoHorizontalScroll(page);

    if (state.id === 'login') {
      const forgot = card.getByRole('link', { name: 'Забыли пароль?', exact: true });
      const field = card.getByLabel('Пароль', { exact: true });
      const label = card.locator('label').filter({ hasText: /^Пароль$/ });
      const labelRect = (await label.boundingBox())!;
      const forgotRect = (await forgot.boundingBox())!;
      expect(labelRect.x + labelRect.width).toBeLessThan(forgotRect.x);
      expect(Math.abs(labelRect.y + labelRect.height / 2 - forgotRect.y - forgotRect.height / 2)).toBeLessThan(3);
      await forgot.focus();
      await expect(forgot).toBeFocused();
      await expect(field).toBeEditable();
      const register = card.getByRole('link', { name: 'Зарегистрироваться', exact: true });
      if (info.project.name === 'desktop') await register.press('Enter');
      else await register.tap();
      await expect(page).toHaveURL(url => url.pathname === '/signup' && url.searchParams.get('next') === destination);
      await page.goBack();
    }
    if (state.id === 'signup') {
      for (const label of ['Условия использования', 'Как используются данные']) {
        const documentLink = card.getByRole('link', { name: label, exact: true });
        await expect(documentLink).toHaveAttribute('target', '_blank');
        await expect(documentLink).not.toHaveClass(/\bbtn\b/);
      }
    }

    const [label, target] = state.actions[0];
    const action = card.getByRole('link', { name: label, exact: true });
    if (info.project.name === 'desktop') await action.press('Enter');
    else await action.tap();
    await expect(page).toHaveURL(url => url.pathname === target && url.searchParams.get('next') === destination && !url.searchParams.has('token'));
  });
}

test('Непригодная ссылка: одно подчёркнутое действие возвращает к запросу письма', async ({ page }, info) => {
  // The demo refuses any token without a prior email request; no account or mail is changed.
  await page.goto('/reset-password' + search + '&token=unusable-local-link');
  await page.getByLabel('Новый пароль', { exact: true }).fill('Synthetic uncommon reset sample!');
  await page.getByRole('button', { name: 'Сохранить пароль', exact: true }).click();
  const heading = page.getByRole('heading', { name: 'Ссылка больше не действует', level: 1 });
  await expect(heading).toBeFocused();
  const card = page.locator('.trk-auth-card');
  await expect(card.getByRole('button')).toHaveCount(0);
  await expect(card.getByRole('link')).toHaveCount(1);
  const retry = card.getByRole('link', { name: 'Запросить новую ссылку', exact: true });
  await expectInlineLink(retry, '/reset-password' + search);
  await expectNoHorizontalScroll(page);
  const proof = process.env.TOPREPET_AUTH_SECONDARY_PROOF;
  if (proof) await page.screenshot({path: `${proof}-${info.project.name}-reset-expired.png`, fullPage: true, animations: 'disabled'});
  if (info.project.name === 'desktop') await retry.press('Enter');
  else await retry.tap();
  await expect(page).toHaveURL(url => url.pathname === '/reset-password' && url.searchParams.get('next') === destination && !url.searchParams.has('token'));
  await expect(page.getByLabel('Почта', { exact: true })).toBeEditable();
});

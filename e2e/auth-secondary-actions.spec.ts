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

async function expectSecondary(link: Locator, text: string, href: string) {
  await expect(link).toHaveAttribute('href', href);
  await expect(link).toHaveClass(/\bbtn-line\b/, { timeout: 1_500 });
  await expect(link).toHaveCSS('text-decoration-line', 'none');
  const box = await link.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const card = element.closest('.trk-auth-card')!.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const textRange = document.createRange();
    textRange.selectNodeContents(element);
    return {
      height: rect.height,
      width: rect.width,
      cardWidth: card.width,
      textWidth: textRange.getBoundingClientRect().width,
      overflow: element.scrollWidth > element.clientWidth + 1,
      gradient: style.backgroundImage,
    };
  });
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeLessThan(box.cardWidth - 24);
  expect(box.width).toBeGreaterThan(box.textWidth + 12);
  expect(box.overflow, text).toBe(false);
  expect(box.gradient).not.toBe('none');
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
      await expectSecondary(card.getByRole('link', { name: label, exact: true }), label, target + search);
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

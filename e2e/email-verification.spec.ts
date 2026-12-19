import { expect, test, type Page } from '@playwright/test';
import type { User } from '../frontend/src/new-design/api/types';

const apiOrigin = process.env.E2E_RELEASE_ORIGIN;
const email = 'new-reader-for-email-check@example.invalid';
const nextPage = '/teachers?sort=price_desc#catalog-test';
const code = '001042';
const replacementCode = '015210';
const password = 'Synthetic-email-test-only-42!';
const badCode = '000000';
const codeError = 'Код неверный или истёк. Проверьте его или запросите новый.';

async function fixture(
  page: Page,
  baseURL: string,
  initialUser: Pick<User, 'role' | 'onboarded' | 'emailVerified'>,
  simulatePublicOrigin = false,
  holdResend?: Promise<void>,
) {
  const local = new URL(baseURL);
  const api = new URL(apiOrigin!);
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(local.hostname) ||
    !['http:', 'https:'].includes(local.protocol)
  ) {
    throw new Error('The email fixture must serve a loopback-only frontend');
  }
  if (
    api.protocol !== 'https:' ||
    !api.hostname.endsWith('.invalid') ||
    api.origin !== apiOrigin
  ) {
    throw new Error(
      'The email fixture only accepts a synthetic HTTPS origin under .invalid',
    );
  }
  const localOrigin = local.origin;
  // Never connect to a real production host. In the analytics test, serve the local bundle under the public hostname.
  const frontendOrigin = simulatePublicOrigin
    ? 'https://toprepet.ru'
    : localOrigin;
  const calls: string[] = [];
  let user: User = {
    ...initialUser,
    id: 'auth-browser-test',
    name: 'Проверочный аккаунт',
    email,
    timezone: 'Europe/Moscow',
  };
  let session = false;
  let activeCode: string | null = null;
  await page.context().route('**/*', async (route) => {
    const target = new URL(route.request().url());
    if (target.origin === frontendOrigin) {
      if (!simulatePublicOrigin) return route.continue();
      const localTarget = new URL(localOrigin);
      localTarget.pathname = target.pathname;
      localTarget.search = target.search;
      const response = await route.fetch({
        url: localTarget.href,
        maxRedirects: 0,
      });
      return route.fulfill({ response });
    }
    if (target.origin !== apiOrigin) return route.abort();
    const method = route.request().method();
    const headers = {
      'Access-Control-Allow-Origin': frontendOrigin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    const respond = (json: unknown, status = 200) =>
      route.fulfill({ json, status, headers });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    calls.push(method + ' ' + target.pathname);
    if (target.pathname === '/auth/me')
      return respond(
        session ? user : { message: 'Войдите' },
        session ? 200 : 401,
      );
    if (
      target.pathname === '/auth/signup' ||
      target.pathname === '/auth/login'
    ) {
      session = true;
      if (target.pathname === '/auth/signup') {
        expect(route.request().postDataJSON().role).toBe(user.role);
        if (!user.emailVerified) activeCode = code;
      }
      return respond(user, target.pathname.endsWith('signup') ? 201 : 200);
    }
    if (target.pathname === '/auth/verify/resend') {
      if (!session) return respond(null, 401);
      await holdResend;
      activeCode = replacementCode;
      return route.fulfill({ status: 204, headers });
    }
    if (target.pathname === '/auth/verify') {
      if (!session) return respond(null, 401);
      if (route.request().postDataJSON().token !== activeCode)
        return respond({ message: codeError }, 400);
      activeCode = null;
      user = { ...user, emailVerified: true };
      return respond(user);
    }
    if (target.pathname === '/me/onboarding') {
      user = { ...user, onboarded: true };
      return respond(user);
    }
    if (target.pathname === '/tutors')
      return respond({ items: [], total: 0, nextCursor: null });
    if (
      /^\/(?:me\/notifications|me\/lessons|conversations)$/.test(
        target.pathname,
      )
    )
      return respond([]);
    return respond({ message: 'Тестовый маршрут не настроен' }, 404);
  });
  return { calls, frontendOrigin };
}

async function submit(page: Page, entry: 'signup' | 'login') {
  if (entry === 'signup')
    await page.getByLabel('Имя', { exact: true }).fill('Проверочный аккаунт');
  await page.getByLabel('Почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  if (entry === 'signup') {
    await page.getByLabel('Повторите пароль', { exact: true }).fill(password);
    await page.getByText('Принимаю правила регистрации').click();
  }
  await page
    .getByRole('button', {
      name: entry === 'signup' ? 'Создать аккаунт' : 'Войти',
      exact: true,
    })
    .click();
}

const verifyHeading = (page: Page) =>
  page.getByRole('heading', { name: 'Проверьте почту' });
const codeInput = (page: Page) => page.getByLabel('Код из письма');
const confirm = (page: Page) =>
  page.getByRole('button', { name: 'Подтвердить почту' });
const resend = (page: Page) =>
  page.getByRole('button', { name: 'Отправить код ещё раз' });

test.describe('подтверждение почты через HTTP без реальной отправки', () => {
  test.skip(
    !apiOrigin,
    'Требуется HTTP-сборка; почта и ответы API — только тестовые',
  );

  test('регистрация ученика: письмо, неверный код, перезагрузка, онбординг и возврат', async ({
    page,
    baseURL,
  }) => {
    const { calls } = await fixture(page, baseURL!, {
      role: 'student',
      onboarded: false,
      emailVerified: false,
    });
    await page.goto('/signup?next=' + encodeURIComponent(nextPage));
    await submit(page, 'signup');
    await expect(verifyHeading(page)).toBeVisible();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    expect(page.url()).not.toContain(email);
    expect(
      await page
        .locator('#main')
        .evaluate((main) => main.scrollWidth <= main.clientWidth),
    ).toBe(true);
    expect(new URL(page.url()).searchParams.get('next')).toBe(nextPage);
    await expect(resend(page)).toBeDisabled();
    await expect(page.getByText(/^Повтор через \d+ с$/)).toBeVisible();
    await expect(confirm(page)).toBeDisabled();
    await codeInput(page).fill(badCode);
    await confirm(page).click();
    await expect(page.getByText(codeError)).toBeVisible();
    await page.reload();
    await expect(verifyHeading(page)).toBeVisible();
    await codeInput(page).fill(code);
    await confirm(page).click();
    await expect(
      page.getByRole('heading', { name: 'Для кого занятия?' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Дальше' }).click();
    await page.getByRole('button', { name: 'Дальше' }).click();
    await page.getByRole('button', { name: 'Готово' }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/teachers' &&
        url.searchParams.get('sort') === 'price_desc' &&
        url.hash === '#catalog-test',
    );
    expect(calls.filter((call) => call === 'POST /auth/verify')).toHaveLength(
      2,
    );
    expect(calls).not.toContain('POST /auth/verify/resend');
  });

  test('регистрация репетитора открывает анкету только после кода', async ({
    page,
    baseURL,
  }) => {
    await fixture(page, baseURL!, {
      role: 'tutor',
      onboarded: false,
      emailVerified: false,
    });
    await page.goto(
      '/signup?role=tutor&next=' + encodeURIComponent('/tutor/lessons'),
    );
    await submit(page, 'signup');
    await expect(verifyHeading(page)).toBeVisible();
    await codeInput(page).fill(code);
    await confirm(page).click();
    await expect(page).toHaveURL(/\/tutor\/profile\/edit$/);
    expect(await page.evaluate(() => history.state.usr?.from)).toBe(
      '/tutor/lessons',
    );
  });

  test('вход: можно запросить новый код сразу и вернуться на безопасный next', async ({
    page,
    baseURL,
  }) => {
    const { calls } = await fixture(page, baseURL!, {
      role: 'student',
      onboarded: true,
      emailVerified: false,
    });
    await page.goto('/verify-email?next=' + encodeURIComponent(nextPage));
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get('next')).toBe(nextPage);
    await submit(page, 'login');
    await expect(verifyHeading(page)).toBeVisible();
    await resend(page).click();
    await expect(page.getByText('Письмо отправлено ещё раз')).toBeVisible();
    await expect(resend(page)).toBeDisabled();
    await expect(page.getByText(/^Повтор через \d+ с$/)).toBeVisible();
    await codeInput(page).fill(replacementCode);
    await confirm(page).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/teachers' &&
        url.searchParams.get('sort') === 'price_desc' &&
        url.hash === '#catalog-test',
    );
    expect(calls.filter((call) => call.startsWith('POST /auth/'))).toEqual([
      'POST /auth/login',
      'POST /auth/verify/resend',
      'POST /auth/verify',
    ]);
  });

  test('не возвращает репетитора на закодированную ссылку авторизации', async ({
    page,
    baseURL,
  }) => {
    let finishResend!: () => void;
    const holdResend = new Promise<void>((resolve) => {
      finishResend = resolve;
    });
    const { calls } = await fixture(
      page,
      baseURL!,
      { role: 'tutor', onboarded: true, emailVerified: false },
      false,
      holdResend,
    );
    await page.goto(
      '/login?next=' +
        encodeURIComponent('/x/../auth/%76erify?token=test-token-not-a-code'),
    );
    await submit(page, 'login');
    await expect(verifyHeading(page)).toBeVisible();
    expect(page.url()).not.toContain('test-token-not-a-code');
    await resend(page).click();
    try {
      await codeInput(page).fill(replacementCode);
      await expect(confirm(page)).toBeDisabled();
    } finally {
      finishResend();
    }
    await expect(page.getByText('Письмо отправлено ещё раз')).toBeVisible();
    await expect(codeInput(page)).toHaveValue(replacementCode);
    await confirm(page).click();
    await expect(page).toHaveURL(/\/tutor\/lessons$/);
    expect(calls.filter((call) => call === 'POST /auth/verify')).toHaveLength(
      1,
    );
  });

  for (const entry of ['signup', 'login'] as const) {
    test(`${entry}: emailVerified=true сохраняет прежний быстрый путь`, async ({
      page,
      baseURL,
    }) => {
      const { calls } = await fixture(page, baseURL!, {
        role: 'student',
        onboarded: entry === 'login',
        emailVerified: true,
      });
      const redirects: string[] = [];
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) redirects.push(frame.url());
      });
      await page.goto('/' + entry + '?next=' + encodeURIComponent(nextPage));
      await submit(page, entry);
      await expect(page).toHaveURL(
        entry === 'signup'
          ? /\/onboarding\?next=/
          : /\/teachers\?sort=price_desc#catalog-test$/,
      );
      expect(redirects.join(',')).not.toContain('/verify-email');
      expect(calls).not.toContain('POST /auth/verify');
    });
  }

  test('Метрика не видит экран, адрес и код даже с согласием', async ({
    page,
    baseURL,
  }) => {
    const { frontendOrigin } = await fixture(
      page,
      baseURL!,
      { role: 'student', onboarded: true, emailVerified: false },
      true,
    );
    await page.addInitScript(() => {
      localStorage.setItem(
        'toprepet-cookie-consent-v1',
        JSON.stringify({ version: 1, choice: 'all', at: Date.now() }),
      );
      const telemetry: unknown[][] = [];
      Object.assign(window, {
        _testMetrika: telemetry,
        ym: (...args: unknown[]) => telemetry.push(args),
      });
    });
    const telemetry = () =>
      page.evaluate(() => JSON.stringify(Reflect.get(window, '_testMetrika')));
    await page.goto(
      frontendOrigin + '/login?next=' + encodeURIComponent(nextPage),
    );
    await submit(page, 'login');
    await expect(verifyHeading(page)).toBeVisible();
    await expect(telemetry()).resolves.toBe('[]');
    await page.reload();
    await resend(page).click();
    await codeInput(page).fill(replacementCode);
    await expect(telemetry()).resolves.toBe('[]');
    await confirm(page).click();
    await expect(page).toHaveURL(/\/teachers\?sort=price_desc#catalog-test$/);
    await expect.poll(telemetry).toContain('"hit"');
    const events = await telemetry();
    expect(events).not.toContain('/verify-email');
    expect(events).not.toContain(email);
    expect(events).not.toContain(replacementCode);
  });
});

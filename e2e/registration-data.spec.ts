import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/?$/;
const apiUrl = process.env.E2E_API_URL;
test.use({
  serviceWorkers: 'block',
  ...(process.env.E2E_NEW_BROWSER === 'webkit'
    ? { browserName: 'webkit' }
    : {}),
});

for (const role of ['student', 'tutor'] as const) {
  test(`TR-072: ${role} can inspect registration data, refuse analytics and sign up`, async ({
    page,
    context,
    baseURL,
  }, info) => {
    test.skip(
      !loopback.test(baseURL ?? '') || !!(apiUrl && !loopback.test(apiUrl)),
      'The synthetic registration flow requires a local app and API',
    );
    const width = page.viewportSize()!.width;
    test.skip(width > 390, 'Compact and normal mobile registration screens');
    const name = 'Проверка регистрации';
    const email = `registration-${role}-${width}-${info.retry}-${Date.now()}@example.invalid`;
    const password = 'Synthetic-local-signup-81!';
    const analytics: string[] = [];
    let signupPosts = 0;
    const allowedOrigins = [
      new URL(baseURL!).origin,
      ...(apiUrl ? [new URL(apiUrl).origin] : []),
    ];
    // Never submit test data to a deployed site or contact any external service.
    await context.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (/^(?:[^.]+\.)?mc\.yandex\.(?:ru|com)$/.test(url.hostname))
        analytics.push(url.origin);
      if (!allowedOrigins.includes(url.origin)) return route.abort();
      if (request.method() === 'POST' && url.pathname.endsWith('/auth/signup'))
        signupPosts += 1;
      return route.continue();
    });
    await page.goto('/signup');
    const roleTab = page.getByRole('tab', {
      name: role === 'tutor' ? 'Хочу преподавать' : 'Хочу учиться',
    });
    await roleTab.click();
    await expect(roleTab).toHaveAttribute('aria-selected', 'true');
    const fields = [
      [page.getByLabel('Имя', { exact: true }), name],
      [page.getByLabel('Почта', { exact: true }), email],
      [page.getByLabel('Пароль', { exact: true }), password],
      [page.getByLabel('Повторите пароль', { exact: true }), password],
    ] as const;
    for (const [field, value] of fields) await field.fill(value);
    const termsLink = page.getByRole('link', { name: 'Читать правила регистрации', exact:true });
    await expect(termsLink).toHaveAttribute('href', '/legal/terms/#registration-data');
    const [legal] = await Promise.all([page.waitForEvent('popup'), termsLink.click()]);
    await expect(legal).toHaveURL(/\/legal\/terms\/#registration-data$/);
    await legal.waitForLoadState('domcontentloaded');
    const section = legal.getByRole('heading', { name: 'Данные регистрации' });
    // toBeVisible() alone also passes when the heading is below the fold.
    await expect(section).toBeInViewport({ ratio: 1, timeout: 5000 });
    const position = await section.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const header = document
        .querySelector('.trh-public-nav .hdr')
        ?.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        view: innerHeight,
        header: header?.bottom ?? 0,
      };
    });
    expect(position.top).toBeGreaterThanOrEqual(position.header);
    expect(position.top).toBeLessThan(160);
    expect(position.bottom).toBeLessThan(position.view);
    await expect(
      legal
        .locator('#registration-data')
        .getByText(new RegExp(SIGNUP_TERMS_VERSION)),
    ).toBeInViewport();
    await legal.getByRole('link', { name: 'Настроить аналитику' }).click();
    await legal.getByRole('button', { name: 'Отключить аналитику' }).click();
    await expect(
      legal.getByText('Аналитика отключена.', { exact: true }),
    ).toBeVisible();
    await legal.close();

    await expect(page).toHaveURL(/\/signup\/?$/);
    for (const [field, value] of fields) await expect(field).toHaveValue(value);
    await expect(roleTab).toHaveAttribute('aria-selected', 'true');
    const consent = page.getByRole('checkbox', {
      name: 'Принимаю правила регистрации',
    });
    const submit = page.getByRole('button', { name: 'Создать аккаунт' });
    await expect(consent).not.toBeChecked();
    await submit.click();
    await expect(
      page.getByText('Нужно согласие, чтобы создать аккаунт'),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/signup\/?$/);
    expect(signupPosts).toBe(0);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(
              localStorage.getItem('toprepet-cookie-consent-v1') ?? '{}',
            ).choice,
        ),
      )
      .toBe('necessary');
    await page
      .getByText('Принимаю правила регистрации', { exact: true })
      .click();
    await expect(consent).toBeChecked();
    let needsVerification = false;
    if (apiUrl) {
      const sent = page.waitForResponse(
        (response) =>
          response.url().endsWith('/auth/signup') &&
          response.request().method() === 'POST',
      );
      await submit.click();
      const response = await sent;
      expect(response.status()).toBe(201);
      const payload = await response.json();
      expect(typeof payload.emailVerified).toBe("boolean");
      needsVerification = !payload.emailVerified;
      expect(signupPosts).toBe(1);
      expect(response.request().postDataJSON()).toMatchObject({
        role,
        termsVersion: SIGNUP_TERMS_VERSION,
      });
    } else await submit.click();
    await expect(page).toHaveURL(
      needsVerification ? /\/verify-email\/?$/ : role === 'student' ? /\/me\/account\/?$/ : /\/tutor\/account\/?$/,
    );
    expect(analytics).toEqual([]);
  });
}

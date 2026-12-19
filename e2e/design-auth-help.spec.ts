import { expect, test, type Locator } from '@playwright/test';

test.use({
  serviceWorkers: 'block',
  ...(process.env.E2E_NEW_BROWSER === 'webkit'
    ? { browserName: 'webkit' }
    : {}),
});

test.beforeEach(async ({ context, baseURL }) => {
  test.skip(
    !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/?$/.test(baseURL ?? ''),
    'Только локальная демосборка',
  );
  const origin = new URL(baseURL!).origin;
  // Only test the local demo. Never send data or open a support conversation.
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
});

async function expectReadableWord(item: Locator, word: string) {
  await expect(item).toBeVisible();
  await item.evaluate(() => document.fonts.ready.then(() => undefined));
  expect(
    await item.evaluate((element, expected) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const bounds = element.getBoundingClientRect();
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const start = node.textContent?.indexOf(expected) ?? -1;
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + expected.length);
        const fragments = Array.from(range.getClientRects());
        return (
          fragments.length === 1 &&
          fragments[0].left >= bounds.left - 1 &&
          fragments[0].right <= bounds.right + 1
        );
      }
      return false;
    }, word),
    `Слово «${word}» не режется и не распадается на строки`,
  ).toBe(true);
}

test('регистрация: подпись роли целиком видна и роль доступна с клавиатуры', async ({
  page,
}) => {
  await page.goto('/signup');
  const student = page.getByRole('tab', { name: 'Хочу учиться' });
  const tutor = page.getByRole('tab', { name: 'Хочу преподавать' });
  await expectReadableWord(tutor, 'преподавать');
  const height = (await tutor.boundingBox())!.height;
  expect(height).toBeGreaterThanOrEqual(44);
  await student.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tutor).toBeFocused();
  await expect(tutor).toHaveAttribute('aria-selected', 'true');
  await expectReadableWord(tutor, 'преподавать');
});

test('на странице входа нет подсказок с тестовыми данными', async ({ page }) => {
  await page.goto('/login');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible();
  await expect(main).not.toContainText(/демо-вход|пароль — demo|olga@mail\.ru|admin@toprepet\.ru/i);
  await expect(main.locator('input[type=email]')).toHaveValue('');
  await expect(main.locator('input[type=password]')).toHaveValue('');
  await expect(main.getByRole('button', { name: 'Войти', exact: true })).toBeVisible();
});

test('регистрация: ошибка почты фокусируется и остаётся видимой без потери данных', async ({
  page,
}) => {
  await page.goto('/signup?role=tutor');
  const name = page.getByLabel('Имя', { exact: true });
  const email = page.getByLabel('Почта', { exact: true });
  const password = page.getByLabel('Пароль', { exact: true });
  const repeat = page.getByLabel('Повторите пароль', { exact: true });
  const consent = page.getByRole('checkbox', {
    name: 'Принимаю правила регистрации',
  });
  const submit = page.getByRole('button', { name: 'Создать аккаунт' });
  await name.fill('Тестовый репетитор');
  await email.fill('не-почта');
  await password.fill('Local-demo-password-73!');
  await repeat.fill('Local-demo-password-73!');
  await page.getByText('Принимаю правила регистрации', { exact: true }).click();
  await submit.click();

  const feedback = page.getByText('Введите почту, например name@mail.ru', {
    exact: true,
  });
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAccessibleDescription(
    'Введите почту, например name@mail.ru',
  );
  await expect(feedback).toBeInViewport({ ratio: 1 });
  await expect(email).toHaveValue('не-почта');
  await expect(name).toHaveValue('Тестовый репетитор');
  await expect(password).toHaveValue('Local-demo-password-73!');
  await expect(repeat).toHaveValue('Local-demo-password-73!');
  await expect(consent).toBeChecked();
  await expect(
    page.getByRole('tab', { name: 'Хочу преподавать' }),
  ).toHaveAttribute('aria-selected', 'true');

  await email.fill('design-regression@example.invalid');
  await expect(feedback).toHaveCount(0);
  await page.getByText('Принимаю правила регистрации', { exact: true }).click();
  await submit.click();
  await expect(consent).toBeFocused();
  await expect(consent).toHaveAccessibleDescription(
    'Нужно согласие, чтобы создать аккаунт',
  );
  await expect(
    page.getByText('Нужно согласие, чтобы создать аккаунт', { exact: true }),
  ).toBeInViewport({ ratio: 1 });
});

test('вход: ошибки формы ведут к первому полю и доступны для чтения', async ({
  page,
}) => {
  await page.goto('/login');
  const email = page.getByLabel('Почта', { exact: true });
  await email.fill('некорректная');
  await page.locator('main button[type=submit]').click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription(
    'Введите почту, например name@mail.ru',
  );
  await expect(
    page.getByText('Введите почту, например name@mail.ru', { exact: true }),
  ).toBeInViewport({ ratio: 1 });
});

test('разборы: блок задания имеет уровень секции, а не заголовок карточки', async ({
  page,
}) => {
  await page.goto('/learn');
  await expect(
    page.getByRole('heading', { name: 'Разобраться с заданием', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Есть своё задание?', level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Спросить ИИ', exact: true }),
  ).toHaveAttribute('href', '/assistant');
});

test('документы: ссылка «Помощь» ведёт к способам обращения', async ({
  page,
}) => {
  await page.goto('/legal/payment-refund/');
  await page
    .locator('main')
    .getByRole('link', { name: '«Помощь»', exact: true })
    .click();
  const help = page.getByRole('region', { name: 'Связаться с поддержкой' });
  await expect(help).toBeVisible();
  await expect(
    help.getByRole('link', { name: 'Открыть мои уроки' }),
  ).toHaveAttribute('href', '/me/lessons');
  await expect(
    help.getByRole('link', { name: 'Написать в Telegram' }),
  ).toHaveAttribute('href', 'https://t.me/toprepet_manager');
});

test('статические формы доступны для ввода и отправки только с React', async ({
  context,
}) => {
  let resumeScripts = () => {};
  const scriptsReady = new Promise<void>(
    (resolve) => (resumeScripts = resolve),
  );
  await context.route('**/*.js', async (route) => {
    await scriptsReady;
    await route.continue().catch(() => undefined);
  });

  const paths = [
    '/login/',
    '/signup/',
    '/reset-password/',
    '/blog/admin/login/',
  ];
  const forms = await Promise.all(paths.map(() => context.newPage()));
  try {
    await Promise.all(
      forms.map(async (page, index) => {
        await page.goto(paths[index], { waitUntil: 'commit' });
        const form = page
          .locator('main form')
          .filter({ has: page.locator('input[type=email]') });
        await expect(form).toHaveAttribute('method', 'post');
        await expect(form.locator('button[type=submit]')).toBeDisabled();
        // Native autofill hints stay present, but early typing would be lost if hydration remounts the form.
        const email = form.locator('input[type=email]');
        await expect(email).not.toBeEditable();
        await expect(email).toHaveAttribute(
          'autocomplete',
          /^(username|email)$/,
        );
        const password = form.locator('input[type=password]').first();
        if (await password.count()) {
          await expect(password).not.toBeEditable();
          await expect(password).toHaveAttribute(
            'autocomplete',
            /^(?:current|new)-password$/,
          );
        }
      }),
    );
  } finally {
    resumeScripts();
  }
  await Promise.all(
    forms.map(async (page) => {
      const form = page
        .locator('main form')
        .filter({ has: page.locator('input[type=email]') });
      await expect(form.locator('button[type=submit]')).toBeEnabled();
      await expect(form.locator('input[type=email]')).toBeEditable();
      const password = form.locator('input[type=password]').first();
      if (await password.count()) await expect(password).toBeEditable();
    }),
  );
});

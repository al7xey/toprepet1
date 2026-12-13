import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { bookFromChat, verifyBookingAfterRestart } from './student-persistence';
import { expectNoHorizontalScroll, login } from './helpers';
import {
  auditContactScreen,
  register,
  reopen,
  verifyFreeListing,
} from './fresh-contact';

const phase = process.env.E2E_NEW_PHASE;
const run = process.env.E2E_NEW_RUN;
if (phase && process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });
const flow =
  phase === 'restart'
    ? 'повторный вход после перезапуска → сообщения и подтверждённый урок'
    : phase
      ? 'регистрация → сообщение и ответ → запись без оплаты'
      : 'вход → первое сообщение и ответ';

// Only the isolated database created by staging.sh: each device gets its own
// student and each route a different teacher, so every pair starts without a chat.
const api = process.env.E2E_API_URL;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(
  !local.test(api ?? '') || !local.test(process.env.E2E_BASE_URL ?? ''),
  'Нужен локальный стенд с PostgreSQL',
);

async function localOnly(context: BrowserContext) {
  await context.route('**/*', (route) =>
    [process.env.E2E_BASE_URL, api].includes(
      new URL(route.request().url()).origin,
    )
      ? route.continue()
      : route.abort(),
  );
}

async function send(page: Page, id: string, text: string) {
  await page.getByLabel('Сообщение', { exact: true }).fill(text);
  const sent = page.waitForResponse(
    (r) =>
      r.url() === api + '/conversations/' + id + '/messages' &&
      r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  const response = await sent;
  expect(response.status()).toBe(201);
  await expect(
    page.locator('.tg-thread').getByText(text, { exact: true }),
  ).toBeVisible();
  return response.request().postDataJSON();
}

// Wait for the recipient's own API request so a stale preview or a local echo
// cannot stand in for delivery to the other account.
async function read(
  page: Page,
  id: string,
  text: string,
  open: () => Promise<unknown>,
) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().split('?')[0] === api + '/conversations/' + id + '/messages' &&
        r.request().method() === 'GET',
      { timeout: 20000 },
    ),
    open(),
  ]);
  expect(response.status()).toBe(200);
  expect(await response.json()).toContainEqual(
    expect.objectContaining({ text }),
  );
  await expect(
    page.locator('.tg-thread').getByText(text, { exact: true }),
  ).toBeVisible();
}

for (const source of ['learn', 'search'] as const) {
  test(
    'стенд: ' + source + ' → ' + flow,
    async ({ page, isMobile, browser, baseURL, viewport }) => {
      const study = source === 'learn';
      const name = study ? 'Анна Соколова' : 'Мария Лебедева';
      const tutor = study ? 'anna-sokolova' : 'maria-lebedeva';
      const student = isMobile ? 'irina.demo@mail.ru' : 'sergey.demo@mail.ru';
      const text =
        (study ? 'Как найти процент от числа?' : 'Можно обсудить занятия?') +
        (isMobile ? ' Пишу с телефона.' : ' Пишу с компьютера.');
      const answer = 'Да, давайте разберёмся!';
      const email =
        `smoke-${run}-${source}-${viewport?.width}@example.invalid`.toLowerCase();
      if (phase) {
        test.setTimeout(120000);
        expect(run).toBeTruthy();
        await localOnly(page.context());
        if (phase === 'restart') {
          await reopen(page, email, name, text, answer);
          await verifyBookingAfterRestart(page, source, tutor, name);
          return;
        }
      }
      const writes: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          request.url().startsWith(api + '/')
        ) {
          writes.push(new URL(request.url()).pathname);
        }
      });
      // Explicitly opt into attribution for this test; the real default is off.
      await page.addInitScript(() => localStorage.setItem('toprepet-cookie-consent-v1',
        JSON.stringify({ version: 1, choice: 'all', at: Date.now() })));
      await page.goto('/');
      const hero = page.locator('.trh-hero');
      // Initial route is lazy; wait for it before measuring the first viewport.
      await hero.waitFor({ state: 'visible', timeout: 20000 });
      const mobile = (page.viewportSize()?.width ?? 0) <= 760;
      const learn = (mobile ? hero : page.locator('.p-home-study-actions')).getByRole('link', {
        name: 'Разобраться с заданием',
        exact: true,
      });
      const search = hero.getByRole('link', { name: 'Найти репетитора', exact: true });
      const secondary = mobile ? learn : hero.getByRole('link', { name: 'Создать заявку', exact: true });
      await expect(learn).toHaveAttribute('href', '/learn');
      await expect(search).toBeInViewport({ ratio: 1 });
      await expect(secondary).toBeInViewport({ ratio: 1 });
      const pairedSizing = mobile ? ['height', 'width', 'font-size', 'font-weight'] : ['height', 'width'];
      for (const prop of pairedSizing) {
        await expect(search).toHaveCSS(prop, await secondary.evaluate(
          (el, key) => getComputedStyle(el).getPropertyValue(key), prop,
        ));
      }
      if (!mobile) {
        await expect(search).toHaveCSS('font-size', '19px');
        await expect(secondary).toHaveCSS('font-size', '17px');
        await expect(secondary).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      }
      await expectNoHorizontalScroll(page);
      await expect(hero.locator('h1')).toBeInViewport({ ratio: 1 });
      if (phase) await auditContactScreen(page);
      if (study) {
        await learn.click();
        await page.getByRole('link', { name: 'Проценты от числа' }).click();
        await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
        await page.getByText('30', { exact: true }).click();
        await page
          .getByRole('button', { name: 'Проверить', exact: true })
          .click();
        await expect(page.getByText('Верных ответов: 1 из 1')).toBeVisible();
        if (phase) await auditContactScreen(page);
        await page.getByRole('link', { name: 'К тестовой анкете' }).click();
      } else {
        await search.click();
        const query = page.getByRole('searchbox');
        await query.fill('Лебедева');
        await query.press('Enter');
        const profile = page.locator('a.tc').filter({ hasText: name });
        await expect(profile).toBeVisible();
        if (phase) await auditContactScreen(page);
        await profile.click();
      }
      await expect(
        page.getByRole('heading', { name, exact: true }),
      ).toBeVisible();
      await expectNoHorizontalScroll(page);
      const contact = page.getByRole('button', {
        name: 'Написать',
        exact: true,
      });
      if (phase) {
        await expect(contact).toBeInViewport({ ratio: 1 });
        await auditContactScreen(page);
      }
      await contact.click();
      await expect(page).toHaveURL(/\/login\?next=/);
      const next = new URL(
        new URL(page.url()).searchParams.get('next')!,
        baseURL,
      );
      expect(next.pathname).toBe('/me/chats/new');
      expect(next.searchParams.get('tutor')).toBe(tutor);
      const opened = page.waitForResponse(
        (r) =>
          r.url() === api + '/conversations' && r.request().method() === 'POST',
      );
      const authenticate = async () => {
        if (phase) {
          await register(page, email);
        } else {
          // Do not use login() here: navigating straight to /login would erase next.
          await page.locator('input[type=email]').fill(student);
          await page.locator('input[type=password]').fill('demo');
          await page.locator('main button[type=submit]').click();
        }
      };
      const [created] = await Promise.all([opened, authenticate()]);
      expect(created.ok()).toBe(true);
      const chat = await created.json();
      expect(chat.tutorId).toBe(tutor);
      expect(chat.lastMessage).toBe('');
      await expect(page).toHaveURL(baseURL + '/me/chats/' + chat.id);
      await expectNoHorizontalScroll(page);
      if (phase) {
        const input = page.getByLabel('Сообщение', { exact: true });
        await expect(input).toBeEditable();
        await expect(input).toBeInViewport({ ratio: 1 });
        await auditContactScreen(page);
      }
      expect((await send(page, chat.id, text)).entrySource).toBe(source);
      expect(
        writes.filter((path) =>
          /^\/(bookings|requests|payments|tutor\/placement)(\/|$)/.test(path),
        ),
      ).toEqual([]);

      const recipient = await browser.newContext({
        baseURL,
        viewport,
        isMobile,
        hasTouch: isMobile,
        reducedMotion: 'reduce',
      });
      try {
        if (phase) await localOnly(recipient);
        const teacher = await recipient.newPage();
        const teacherEmail = tutor.split('-')[0] + '@toprepet.ru';
        const [signedIn] = await Promise.all([
          teacher.waitForResponse(
            (r) => r.url() === api + '/auth/login' && r.request().method() === 'POST',
            { timeout: 20000 },
          ),
          login(teacher, teacherEmail),
        ]);
        expect(signedIn.status(), 'ответ входа тестового репетитора').toBe(200);
        expect(await signedIn.json()).toMatchObject({ email: teacherEmail, role: 'tutor' });
        await teacher.goto('/tutor/chats');
        // One tutor can have several identical previews across widths. Select the
        // actual conversation that this student opened, then verify its preview.
        const row = teacher.locator(`a.tg-row[href$="/tutor/chats/${chat.id}"]`);
        await expect(row).toContainText(text);
        await read(teacher, chat.id, text, () => row.click());
        await expect(teacher).toHaveURL(baseURL + '/tutor/chats/' + chat.id);
        await send(teacher, chat.id, answer);
        await read(page, chat.id, answer, () => page.reload());
        if (phase) {
          await bookFromChat(page, teacher, source, tutor, name, chat.id);
          await verifyFreeListing(teacher);
        }
      } finally {
        await recipient.close();
      }
    },
  );
}

import { randomBytes, randomUUID } from 'node:crypto';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { bookFromChat, verifyBookingAfterRestart } from './student-persistence';
import { expectNoHorizontalScroll, login } from './helpers';
import { inspectHomeEntry } from './home-entry';
import { fillQuiz, percentages, scoreText, quizSubmit } from './study-answers';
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
      const returningStudent = { email: randomUUID()+'@example.invalid', password: randomBytes(32).toString('base64url') };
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
      const home = await inspectHomeEntry(page);
      if (phase) await auditContactScreen(page);
      if (study) {
        await home.lesson.click();
        await expect(page).toHaveURL(/\/learn\/?$/);
        await page.getByRole('link', { name: 'Проценты от числа' }).click();
        await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
        await fillQuiz(page, percentages.quiz);
        await quizSubmit(page).click();
        await expect(page.getByText(scoreText(percentages.quiz.length, percentages.quiz))).toBeVisible();
        if (phase) await auditContactScreen(page);
        await page.getByRole('link', { name: 'Анкета по предмету' }).click();
      } else {
        await home.input.fill('Лебедева');
        await home.submit.click();
        await expect(page).toHaveURL(/\/teachers\/?.*\?query=/);
        expect(new URL(page.url()).searchParams.get('query')).toBe('Лебедева');
        await expect(page.getByRole('searchbox')).toHaveValue('Лебедева');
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
      await expect(page).toHaveURL(/\/me\/chats\/new\?/);
      const draft = page.getByLabel('Ваше сообщение', { exact: true });
      await draft.fill(text);
      await page.getByRole('button',{name:'Войти и продолжить',exact:true}).click();
      await expect(page).toHaveURL(/\/login\?next=/);
      const next = new URL(
        new URL(page.url()).searchParams.get('next')!,
        baseURL,
      );
      expect(next.pathname).toBe('/me/chats/new');
      expect(next.searchParams.get('tutor')).toBe(tutor);
      expect(next.searchParams.get('draft')).toBeTruthy();
      expect(decodeURIComponent(page.url())).not.toContain(text);
      if (phase) {
        await register(page,email);
      } else {
        // Provision a returning student only in this isolated loopback database.
        // Keep fixture cookies outside the guest's browser so its return path is real.
        const fixture = await browser.newContext();
        try {
          const signup = await fixture.request.post(api + '/auth/signup',{
            headers:{ Origin: new URL(page.url()).origin },
            data:{ ...returningStudent, role:'student', name:'Ученик стенда', termsVersion:SIGNUP_TERMS_VERSION },
          });
          expect(signup.status()).toBe(201);
        } finally { await fixture.close(); }
        await page.getByLabel('Почта',{exact:true}).fill(returningStudent.email);
        await page.getByLabel('Пароль',{exact:true}).fill(returningStudent.password);
        await page.locator('main button[type=submit]').click();
      }
      await expect(draft).toHaveValue(text);
      expect(writes.filter(path=>path.startsWith('/conversations'))).toEqual([]);
      const [created, sent] = await Promise.all([
        page.waitForResponse(r=>r.url()===api+'/conversations' && r.request().method()==='POST'),
        page.waitForResponse(r=>new URL(r.url()).origin===api && /^\/conversations\/[^/]+\/messages$/.test(new URL(r.url()).pathname) && r.request().method()==='POST'),
        page.getByRole('button',{name:'Отправить сообщение',exact:true}).click(),
      ]);
      expect(sent.status()).toBe(201);
      expect(sent.request().postDataJSON()).toMatchObject({text,entrySource:source});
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
      expect(sent.url()).toBe(api + '/conversations/' + chat.id + '/messages');
      await expect(page.locator('.tg-thread').getByText(text,{exact:true})).toBeVisible();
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

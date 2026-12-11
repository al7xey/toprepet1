import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

// Only the isolated database created by staging.sh: each device gets its own
// student and each route a different teacher, so every pair starts without a chat.
const api = process.env.E2E_API_URL;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(
  !local.test(api ?? '') || !local.test(process.env.E2E_BASE_URL ?? ''),
  'Нужен локальный стенд с PostgreSQL',
);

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
    'стенд: главная → ' +
      source +
      ' → анкета → вход → первое сообщение и ответ',
    async ({ page, isMobile, browser, baseURL, viewport }) => {
      const study = source === 'learn';
      const name = study ? 'Анна Соколова' : 'Мария Лебедева';
      const tutor = study ? 'anna-sokolova' : 'maria-lebedeva';
      const student = isMobile ? 'irina.demo@mail.ru' : 'sergey.demo@mail.ru';
      const writes: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          request.url().startsWith(api + '/')
        ) {
          writes.push(new URL(request.url()).pathname);
        }
      });
      await page.goto('/');
      const hero = page.locator('.trh-hero');
      // Initial route is lazy; wait for it before measuring the first viewport.
      await hero.waitFor({ state: 'visible', timeout: 20000 });
      const learn = hero.getByRole('link', {
        name: 'Разобраться с заданием',
        exact: true,
      });
      const search = hero.getByRole('link', {
        name: 'Найти репетитора',
        exact: true,
      });
      await expect(learn).toBeInViewport({ ratio: 1 });
      await expect(search).toBeInViewport({ ratio: 1 });
      for (const prop of [
        'background-color',
        'height',
        'width',
        'font-size',
        'font-weight',
      ]) {
        await expect(search).toHaveCSS(
          prop,
          await learn.evaluate(
            (el, key) => getComputedStyle(el).getPropertyValue(key),
            prop,
          ),
        );
      }
      await expectNoHorizontalScroll(page);
      if (study) {
        await learn.click();
        await page.getByRole('link', { name: 'Проценты от числа' }).click();
        await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
        await page.getByText('30', { exact: true }).click();
        await page
          .getByRole('button', { name: 'Проверить', exact: true })
          .click();
        await expect(page.getByText('Верных ответов: 1 из 1')).toBeVisible();
        await page.getByRole('link', { name: 'К тестовой анкете' }).click();
      } else {
        await search.click();
        const query = page.getByRole('searchbox');
        await query.fill('Лебедева');
        await query.press('Enter');
        await page.locator('a.tc').filter({ hasText: name }).click();
      }
      await expect(
        page.getByRole('heading', { name, exact: true }),
      ).toBeVisible();
      await expectNoHorizontalScroll(page);
      await page.getByRole('button', { name: 'Написать', exact: true }).click();
      await expect(page).toHaveURL(/\/login\?next=/);
      const next = new URL(
        new URL(page.url()).searchParams.get('next')!,
        baseURL,
      );
      expect(next.pathname).toBe('/me/chats/new');
      expect(next.searchParams.get('tutor')).toBe(tutor);
      // Do not use login() here: navigating straight to /login would erase next.
      await page.locator('input[type=email]').fill(student);
      await page.locator('input[type=password]').fill('demo');
      const opened = page.waitForResponse(
        (r) =>
          r.url() === api + '/conversations' && r.request().method() === 'POST',
      );
      await page.locator('main button[type=submit]').click();
      const chat = await (await opened).json();
      expect(chat.tutorId).toBe(tutor);
      expect(chat.lastMessage).toBe('');
      await expect(page).toHaveURL(baseURL + '/me/chats/' + chat.id);
      await expectNoHorizontalScroll(page);
      const text =
        (study ? 'Как найти процент от числа?' : 'Можно обсудить занятия?') +
        (isMobile ? ' Пишу с телефона.' : ' Пишу с компьютера.');
      expect((await send(page, chat.id, text)).entrySource).toBe(source);
      expect(
        writes.filter((path) =>
          /^\/(bookings|requests|payments)(\/|$)/.test(path),
        ),
      ).toEqual([]);

      const teacher = await browser.newPage({ baseURL, viewport, isMobile });
      try {
        await login(teacher, tutor.split('-')[0] + '@toprepet.ru');
        await teacher.goto('/tutor/chats');
        await read(teacher, chat.id, text, () =>
          teacher.locator('.tg-row').filter({ hasText: text }).click(),
        );
        await expect(teacher).toHaveURL(baseURL + '/tutor/chats/' + chat.id);
        const answer = 'Да, давайте разберёмся!';
        await send(teacher, chat.id, answer);
        await read(page, chat.id, answer, () => page.reload());
      } finally {
        await teacher.close();
      }
    },
  );
}

import { randomBytes, randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

const local = /^http:\/\/127\.0\.0\.1:\d+$/;
const api = process.env.E2E_API_URL;
test.use({
  serviceWorkers: 'block',
  ...(process.env.E2E_NEW_BROWSER === 'webkit'
    ? { browserName: 'webkit' }
    : {}),
});

for (const leave of [false, true]) {
  test(
    leave
      ? 'Ученик: ответ на «Готово» не уводит из кабинета'
      : 'Ученик: ответ на «Готово» не сбрасывает новую цель или возврат к выбору предметов',
    async ({ page, baseURL }) => {
      test.skip(
        !local.test(baseURL ?? '') || !local.test(api ?? ''),
        'Local Django only',
      );
      const password = randomBytes(32).toString('base64url');
      const next = '/teachers?sort=price_desc';
      const posts: string[] = [];
      let committed = 0;
      let release!: () => void;
      await page.route('**/*', async (route) => {
        const req = route.request();
        const origin = new URL(req.url()).origin;
        if (origin !== baseURL && origin !== api) return route.abort();
        if (req.url() !== api + '/me/onboarding' || req.method() !== 'POST')
          return route.continue();
        posts.push(req.postDataJSON().goal);
        // Hold only the reply, after the synthetic student's data has really been saved.
        const response = await route.fetch({ maxRedirects: 0 });
        expect(response.ok()).toBe(true);
        committed++;
        if (committed < 3)
          await new Promise<void>((r) => {
            release = r;
          });
        await route.fulfill({ response });
      });
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true });
      await page.goto('/signup?next=' + encodeURIComponent(next));
      await page.getByLabel('Имя', { exact: true }).fill('Новый ученик');
      await page
        .getByLabel('Почта', { exact: true })
        .fill('onboarding-' + randomUUID() + '@example.invalid');
      await page.getByLabel('Пароль', { exact: true }).fill(password);
      await page.getByLabel('Повторите пароль', { exact: true }).fill(password);
      await page
        .getByText('Принимаю правила регистрации', { exact: true })
        .click();
      await button('Создать аккаунт').click();
      await expect(page).toHaveURL(baseURL + next);
      // Signup resumes the requested destination; onboarding is a voluntary visit.
      await page.goto('/onboarding?next=' + encodeURIComponent(next));
      await page.getByText('Для себя', { exact: true }).click();
      await button('Дальше').click();
      await button('Дальше').click();
      const original = 'Подготовиться к экзамену';
      const revised = 'Разговорная практика';
      await button(original).click();
      const done = button('Готово');
      await done.click();
      await expect.poll(() => committed).toBe(1);
      if (leave) {
        const account = page.getByRole('link', { name: 'Кабинет', exact: true });
        if (!(await account.first().isVisible()))
          await button('Открыть меню').click();
        await account.filter({ visible: true }).first().click();
        await expect(page).toHaveURL(/\/me\/account\/?$/);
        const reply = page.waitForResponse(
          (r) =>
            r.request().method() === 'POST' &&
            r.url() === api + '/me/onboarding',
        );
        release();
        await (await reply).finished();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await expect(page).toHaveURL(/\/me\/account\/?$/);
      } else {
        await button(revised).click();
        await expect(button(revised)).toHaveAttribute('aria-pressed', 'true');
        release();
        await expect(
          page.getByText(/Чтобы сохранить новую цель/),
        ).toBeVisible();
        await expect(button(revised)).toHaveAttribute('aria-pressed', 'true');
        await expectNoHorizontalScroll(page);
        await done.click();
        await expect.poll(() => committed).toBe(2);
        await button('Назад').click();
        await expect(
          page.getByRole('heading', { name: 'Какие предметы нужны?' }),
        ).toBeVisible();
        await button('Английский язык').click();
        await button('Дальше').click();
        await expect(done).toBeDisabled();
        release();
        await expect(done).toBeEnabled();
        await expect(button(revised)).toHaveAttribute('aria-pressed', 'true');
        await done.click();
        await expect(page).toHaveURL(baseURL + next);
        await expectNoHorizontalScroll(page);
      }
      await page.reload();
      await expect(page).toHaveURL(
        leave ? /\/me\/account\/?$/ : baseURL + next,
      );
      expect(posts).toEqual(leave ? [original] : [original, revised, revised]);
      const saved = await page.request.post(api + '/me/data/export', {
        headers: { Origin: baseURL! },
        data: { password },
        maxRedirects: 0,
      });
      expect(saved.ok()).toBe(true);
      expect((await saved.json()).onboarding).toEqual({
        forWhom: 'Для себя',
        subjects: leave ? [] : ['Английский язык'],
        goal: leave ? original : revised,
      });
    },
  );
}

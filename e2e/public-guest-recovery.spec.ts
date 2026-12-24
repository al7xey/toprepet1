import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

const api = process.env.E2E_API_URL;
const capture = process.env.TOPREPET_PUBLIC_CAPTURE;
const cases = [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
  [844, 390],
] as const;

async function shot(page: Page, name: string) {
  if (capture)
    await page.screenshot({
      path: capture + '-' + name + '-' + page.viewportSize()?.width + '.png',
      animations: 'disabled',
    });
}
for (const [width, height] of cases) {
  test.describe(`Гостевой путь ${width}×${height}`, () => {
    test.use({ viewport: { width, height } });
    test('заявка с главной переживает обновление до входа', async ({
      page,
    }) => {
      const seed = 'Подготовка к экзамену';
      await page.goto('/');
      await page.getByRole('searchbox', { name: 'Предмет или имя репетитора' }).fill(seed);
      await page.getByRole('navigation', { name: 'Помощь с учёбой' })
        .getByRole('link', { name: /Создать заявку/ }).click();
      const form = page.getByRole('group', { name: 'Данные заявки' });
      const button = (name: string) => form.getByRole('button', { name, exact: true });
      const description = form.getByRole('textbox', { name: 'Описание задачи' });
      await expect(description).toHaveValue(seed);
      for (const name of ['Математика', '5–9 класс', 'Домашние задания'])
        await button(name).click();
      await button('Выходные').press('Space');
      await description.fill('');
      await page.reload();
      await description.scrollIntoViewIfNeeded();
      await shot(page, 'draft-cleared');
      await expect(description).toHaveValue('');
      for (const name of ['Математика', '5–9 класс', 'Домашние задания', 'Выходные'])
        await expect(button(name)).toHaveAttribute('aria-pressed', 'true');
      const revised = 'Хочу разобраться с квадратными уравнениями.';
      await description.fill(revised);
      await page.reload();
      await expect(description).toHaveValue(revised);
      await expectNoHorizontalScroll(page);
      await page.getByRole('main').getByRole('button', { name: 'Войти', exact: true }).press('Enter');
      await expect(page).toHaveURL(/\/login\?next=/);
      await page.goBack();
      await expect(description).toHaveValue(revised);
    });
    test('профиль из поиска различает ошибку, повтор и отсутствие материалов', async ({
      page,
    }) => {
      test.skip(!api, 'Необходим локальный HTTP-стенд');
      let state: 'fail' | 'recover' | 'empty' = 'fail';
      const calls: string[] = [];
      await page.route(
        (url) =>
          url.origin === new URL(api!).origin &&
          /^\/tutors\/[^/]+\/materials$/.test(url.pathname),
        async (route) => {
          calls.push(state);
          const headers = {
            'access-control-allow-origin': new URL(page.url()).origin,
            'access-control-allow-credentials': 'true',
          };
          await route.fulfill({
            headers,
            status: state === 'fail' ? 503 : 200,
            json:
              state === 'fail'
                ? { message: 'Материалы временно недоступны.' }
                : state === 'empty'
                  ? []
                  : [
                      {
                        id: 'test-material',
                        title: 'Тренировка уравнений',
                        body: 'Решите уравнение и проверьте ответ подстановкой.',
                        subject: 'Математика',
                      },
                    ],
          });
        },
      );
      await page.goto('/');
      await page
        .getByRole('button', { name: 'Найти репетитора', exact: true })
        .click();
      await page.locator('a[data-tutor-id]').first().click();
      const reviews = page.getByRole('region', { name: 'Отзывы', exact: true });
      await expect.poll(() => calls.length).toBeGreaterThan(0);
      await expect(reviews).toBeVisible();
      const material = page.getByRole('region', {
        name: 'Бесплатные материалы',
      });
      await page.evaluate(() => {
        const node = document.querySelector('.trh-pf-scheduling');
        if (node)
          window.scrollBy(
            0,
            node.getBoundingClientRect().bottom -
              Math.min(350, innerHeight * 0.44),
          );
      });
      await shot(page, 'material');
      const retry = material.getByRole('button', { name: /Повторить/ });
      await expect(retry).toBeVisible({ timeout: 3000 });
      const retryBox = await retry.boundingBox();
      expect(retryBox!.width).toBeLessThan(160);
      expect(retryBox!.height).toBeGreaterThanOrEqual(44);
      state = 'recover';
      await retry.press('Enter');
      const summary = material.locator('summary');
      await expect(summary).toHaveText(/Тренировка уравнений/);
      await expect(material).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(summary).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(
        material.getByText('Решите уравнение и проверьте ответ подстановкой.'),
      ).toBeVisible();
      await expectNoHorizontalScroll(page);
      state = 'empty';
      // Navigate back to the same card: empty data must remove this optional
      // section, without reloading the document or losing the catalog context.
      await page.goBack();
      await page.locator('a[data-tutor-id]').first().click();
      await expect.poll(() => calls.at(-1)).toBe('empty');
      await expect(reviews).toBeVisible();
      await expect(material).toHaveCount(0);
    });
  });
}

test('вход отдельно от публикации не импортирует незавершённую гостевую заявку', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Помощь с учёбой' })
    .getByRole('link', { name: /Создать заявку/ })
    .click();
  const math = page.getByRole('button', { name: 'Математика', exact: true });
  await math.click();
  await expect(math).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Войти', exact: true }).first().click();
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/me/requests/new');
  await expect(math).toHaveAttribute('aria-pressed', 'false');
});

test('из поиска в запись: день, время и предмет остаются после настоящего входа', async ({
  page,
}) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(
    !api || !local.test(api),
    'Только отдельный локальный Django с seed_demo',
  );
  await page.goto('/');
  const search = page.getByRole('searchbox', {
    name: 'Предмет или имя репетитора',
  });
  await search.fill('Анна');
  await search.press('Enter');
  // The home showcase also has this tutor. Wait for the actual search results
  // so Enter cannot activate the stale home link during the route transition.
  const results = page.getByRole('region', {
    name: 'Преподаватели',
    exact: true,
  });
  const card = results.locator('a[data-tutor-id="anna-sokolova"]');
  await expect(
    page.getByRole('heading', { name: 'Репетиторы', level: 1 }),
  ).toBeVisible();
  await card.press('Enter');
  const days = page.getByRole('tablist', { name: 'День' });
  await days.getByRole('tab', { selected: true }).press('ArrowRight');
  const chosenDay = days.getByRole('tab', { selected: true });
  await expect(chosenDay).toBeFocused();
  const day = await chosenDay.getAttribute('aria-label');
  const slot = page.getByRole('tabpanel').getByRole('button').first();
  const time = await slot.textContent();
  await slot.press('Enter');
  await expect(slot).toHaveAttribute('aria-pressed', 'true');
  await page
    .getByRole('link', { name: 'Записаться на урок', exact: true })
    .click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(
    page.getByRole('heading', { name: 'Запись на урок' }),
  ).toBeVisible();
  await expect(
    page.getByRole('tab', { name: day!, selected: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('tabpanel')
      .getByRole('button', { name: time!, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('region', { name: 'Итог' }).getByText('Математика', { exact: true }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('link', { name: 'К анкете', exact: true }).click();
  await page
    .getByRole('link', { name: 'Все преподаватели', exact: true })
    .click();
  await expect(card).toBeFocused();
  await expect(page.getByRole('searchbox')).toHaveValue('Анна');
});

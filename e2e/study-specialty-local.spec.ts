import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;

test('репетитор сохраняет тему, гость находит его в каталоге по предмету', async ({
  page,
  browser,
  baseURL,
  isMobile,
}) => {
  test.skip(
    !loopback.test(api ?? '') || !loopback.test(baseURL ?? ''),
    'Только одноразовый стенд',
  );
  const [email, fullName] = isMobile
    ? ['alexander@toprepet.ru', 'Александр Кузнецов']
    : ['dmitry@toprepet.ru', 'Дмитрий Волков'];
  await login(page, email);
  const editor = '/tutor/profile/edit?step=2';
  await page.goto(editor);
  await page.getByRole('button', { name: 'Математика', exact: true }).click();
  const topic = page.getByRole('button', { name: /Проценты от числа/ });
  await expect(topic).toHaveAttribute('aria-pressed', 'false');
  await topic.click();
  await expectNoHorizontalScroll(page);
  const level = page.getByRole('button', { name: '10–11 класс', exact: true });
  if ((await level.getAttribute('aria-pressed')) === 'false')
    await level.click();
  const experience = page.getByLabel('Опыт преподавания');
  if (!(await experience.inputValue()))
    await experience.selectOption('5–10 лет');
  const [saved] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === api + '/tutor/profile' &&
        response.request().method() === 'PATCH',
    ),
    page.getByRole('button', { name: 'Дальше', exact: true }).click(),
  ]);
  expect(saved.ok()).toBe(true);
  expect((await saved.json()).studyTopicKeys).toEqual(['math/percent']);
  await page.goto(editor);
  await expect(topic).toHaveAttribute('aria-pressed', 'true');

  const guest = await browser.newPage({
    baseURL,
    isMobile,
    hasTouch: isMobile,
    viewport: page.viewportSize()!,
  });
  try {
    await guest.goto('/learn/math/percent/');
    await expect(
      guest.getByRole('link', { name: fullName, exact: true }),
    ).toHaveCount(0);
    await guest.getByRole('link', { name: 'Репетиторы: Математика' }).click();
    expect([...new URL(guest.url()).searchParams]).toEqual([
      ['subject', 'Математика'],
    ]);
    await guest.getByRole('link', { name: new RegExp(fullName) }).click();
    await expect(
      guest.getByRole('heading', { name: fullName, exact: true }),
    ).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('subject')).toBe('Математика');
    await expectNoHorizontalScroll(guest);
  } finally {
    await guest.close();
  }
});

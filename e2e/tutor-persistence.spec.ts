import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const phase = process.env.E2E_NEW_PHASE;
const run = process.env.E2E_NEW_RUN;
const api = process.env.E2E_API_URL;
const base = process.env.E2E_BASE_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(
  !loopback.test(api ?? '') ||
    !loopback.test(base ?? '') ||
    !run ||
    !['signup', 'restart'].includes(phase ?? ''),
  'Только изолированный локальный стенд с перезапуском',
);
if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test(
  phase === 'restart'
    ? 'репетитор: повторный вход после рестарта → проверка анкеты и часов → возврат в каталог'
    : 'репетитор: регистрация → анкета → расписание → публикация и пауза',
  async ({ context, page, request, viewport }) => {
    await context.route('**/*', (route) =>
      [base, api].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );
    const email = (
      'tutor-' +
      run +
      '-' +
      viewport?.width +
      '@example.invalid'
    ).toLowerCase();
    // Only the disposable signup and restart share this random local fixture.
    // No credentials in Git or browser storage, even for the seeded test server.
    if (!/^[a-zA-Z0-9]+$/.test(run!)) throw Error('Unexpected run identifier');
    const dir = path.join(tmpdir(), 'toprepet-tutor-fixtures-' + process.getuid!());
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const mode = lstatSync(dir);
    if (!mode.isDirectory() || mode.uid !== process.getuid!() || (mode.mode & 0o077))
      throw Error('Private fixture directory required');
    const file = path.join(dir, email + '.credential');
    if (phase === 'signup') writeFileSync(file, randomBytes(32).toString('base64url'), {mode:0o600,flag:'wx'});
    const password = readFileSync(file, 'utf8');
    const name = 'Ирина Тестова';
    const headline = 'Репетитор по математике для школьников';
    const about =
      'Работаю со школьниками пятый год: разбираем темы с нуля, готовимся к ОГЭ и ЕГЭ.';
    const interval = {
      weekday: 1,
      intervals: [{ from: '15:00', to: '20:00' }],
    };
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const price = page.getByLabel('Цена за урок, ₽');
    const minutes = page.getByLabel('Длительность знакомства, минут');
    const from = page.getByLabel('Понедельник, начало');
    const to = page.getByLabel('Понедельник, конец');
    const paused = page.getByText('Показ приостановлен');
    const visible = page.getByText('Видна ученикам');
    const response = (method: string, path: string) =>
      page.waitForResponse(
        (r) => r.url() === api + path && r.request().method() === method,
      );

    if (phase === 'signup') {
      await page.goto('/signup');
      await page.getByText('Хочу преподавать').click();
      await page.getByLabel('Имя', { exact: true }).fill(name);
      await page.getByLabel('Почта', { exact: true }).fill(email);
      await page.getByLabel('Пароль', { exact: true }).fill(password);
      await page.getByLabel('Повторите пароль', { exact: true }).fill(password);
      await page.getByText(/Принимаю/).click();
      const [signup] = await Promise.all([
        response('POST', '/auth/signup'),
        button('Создать аккаунт').click(),
      ]);
      expect(signup.status()).toBe(201);
      expect(await signup.json()).toMatchObject({ email, role: 'tutor' });
      await expect(page).toHaveURL(/\/tutor\/account\/?$/);
      await page.getByRole('main').getByRole('link', {name: 'Моя анкета', exact: true}).click();
      await expect(page).toHaveURL(/\/tutor\/profile\/?$/);
      await page.getByRole('link', {name: 'Редактировать анкету', exact: true}).click();
      await expect(page).toHaveURL(/\/tutor\/profile\/edit/);
      const next = async () => {
        await expectNoHorizontalScroll(page);
        await button('Дальше').click();
      };
      await page.getByLabel('Коротко о вас').fill(headline);
      await page
        .getByRole('textbox', { name: 'О себе', exact: true })
        .fill(about);
      await next();
      await button('Математика').click();
      await button('5–9 класс').click();
      await page
        .getByLabel('Опыт преподавания')
        .selectOption({ label: '3–5 лет' });
      await next();
      await price.fill('1800');
      await page.getByText('Бесплатное знакомство', { exact: true }).click();
      await minutes.fill('30');
      await next();
      await button('Добавить время').first().click();
      await from.selectOption('15:00');
      await to.selectOption('20:00');
      const [schedule] = await Promise.all([
        response('PUT', '/tutor/schedule'),
        next(),
      ]);
      expect(schedule.status()).toBe(200);
      expect((await schedule.json()).days).toContainEqual(interval);
      await button('Опубликовать анкету').click();
      await expect(visible).toBeVisible();
      await button('Скрыть анкету').click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Скрыть анкету' })
        .click();
      await expect(paused).toBeVisible();
      await expectNoHorizontalScroll(page);
      return;
    }

    // Новый контекст без cookie и localStorage. Проверяем ответ Django и то, что реально видит пользователь.
    await login(page, email, password);
    // Главная кабинета тоже загружает профиль. Не перехватываем ответ
    // предыдущего маршрута, отменённый браузером при переходе в анкету.
    await page.goto('/tutor/profile');
    await expect(paused).toBeVisible();
    const profile = await page.request.get(api + '/tutor/profile');
    expect(profile.status()).toBe(200);
    const saved = await profile.json();
    expect(saved).toMatchObject({
      name,
      headline,
      about,
      subjects: ['Математика'],
      levels: ['5–9 класс'],
      experience: '3–5 лет',
      price: 1800,
      introMinutes: 30,
      status: 'published',
      ownerPaused: true,
    });
    // Отдельный анонимный клиент: владелец видит даже скрытую анкету.
    expect(saved.slug).toBeTruthy();
    const publicURL = api + '/tutors/' + encodeURIComponent(saved.slug);
    expect((await request.get(publicURL)).status()).toBe(404);
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.goto('/tutor/profile/edit?step=3');
    await expect(price).toHaveValue('1800');
    await expect(minutes).toHaveValue('30');
    await expectNoHorizontalScroll(page);
    await page.goto('/tutor/profile/edit?step=4');
    const week = await page.request.get(api + '/tutor/schedule');
    expect(week.status()).toBe(200);
    expect((await week.json()).days).toContainEqual(interval);
    await expect(from).toHaveValue('15:00');
    await expect(to).toHaveValue('20:00');
    await expectNoHorizontalScroll(page);
    await page.goto('/tutor/profile');
    await button('Возобновить показ').click();
    await expect(visible).toBeVisible();
    const publicProfile = await request.get(publicURL);
    expect(publicProfile.status()).toBe(200);
    expect(await publicProfile.json()).toMatchObject({
      name,
      headline,
      studentPrice: 1800,
      introMinutes: 30,
      subjects: ['Математика'],
    });
    await expectNoHorizontalScroll(page);
    unlinkSync(file);
  },
);

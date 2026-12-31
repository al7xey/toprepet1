import { expect, test } from '@playwright/test';
import { ACCOUNTS, login, logout, expectProfileScheduleOpen } from './helpers';

test.describe('catalog and study entry continuity', () => {
  test.skip(
    Boolean(process.env.E2E_API_URL),
    'Uses demo fixtures without editing backend records',
  );

  test('TR-008: study metadata distinguishes index, demo topic and not-found', async ({
    page,
  }) => {
    await page.goto('/learn');
    await expect(page).toHaveTitle(/Разборы заданий и короткие тесты/);
    await page.getByRole('link', { name: 'Проценты от числа' }).click();
    await expect(page).toHaveTitle(
      'Проценты от числа: разбор и тест — TopRepet',
    );
    await expect(page.locator('meta[name=description]')).toHaveAttribute(
      'content',
      /^Математика\./,
    );
    await expect(page.locator('meta[name=robots]')).toHaveAttribute(
      'content',
      'noindex,follow',
    );
    await expect(page.locator('link[rel=canonical]')).toHaveCount(0);
    await page.getByRole('link', { name: 'Все темы' }).click();
    await expect(page).toHaveTitle(/Разборы заданий/);
    await page.goto('/learn/math/missing');
    await expect(page).toHaveTitle('Разбор не найден — TopRepet');
    await expect(page.locator('link[rel=canonical]')).toHaveCount(0);
  });

  test('TR-009: ready tutor remains the addressee after guest login', async ({
    page,
  }) => {
    await login(page, 'tutor');
    await page.goto('/tutor/lessons');
    await page.getByRole('button', { name: '30 минут', exact: true }).click();
    await logout(page);
    await page.goto('/ready');
    await page
      .getByRole('link', { name: 'Написать в чат', exact: true })
      .click();
    const draft = 'Хочу уточнить время занятия.';
    await page.getByLabel('Ваше сообщение').fill(draft);
    await expect(page.getByRole('heading', {name:'Екатерина Морозова'})).toBeVisible();
    await page.getByRole('button',{name:'Войти и продолжить'}).click();
    await expect.poll(() => {
      const next=new URL(page.url()).searchParams.get('next');
      return next&&new URL(next,page.url()).searchParams.get('tutor');
    }).toBe('ekaterina-morozova');
    await page.locator('input[type=email]').fill(ACCOUNTS.student);
    await page.locator('input[type=password]').fill('demo');
    await page.locator('main button[type=submit]').click();
    await expect(page.getByRole('heading', {name:'Екатерина Морозова'})).toBeVisible({timeout:15_000});
    await expect(page.getByLabel('Ваше сообщение')).toHaveValue(draft);
    await expect(page.getByRole('button',{name:'Отправить сообщение'})).toBeVisible();
    // Entering an account does not send the draft. Only the explicit action does.
    const count=()=>page.evaluate(text=>JSON.stringify(JSON.parse(localStorage.getItem('toprepet-mock-v5')!).messages).includes(text),draft);
    expect(await count()).toBe(false);
  });

  test('TR-010: the AI photo entry survives direct signup without mandatory onboarding', async ({
    page,
  }) => {
    await page.goto('/learn');
    await page.getByRole('link', { name: 'Спросить ИИ', exact: true }).click();
    await expect(page).toHaveURL(/\/assistant\/?$/);
    await expect(page.getByRole('textbox', { name: 'Сообщение помощнику' })).toBeVisible();
    await expect(page.locator('input[type=file]')).toHaveCount(0);

    const photoLogin = page.getByRole('link', { name: 'Войти, чтобы прикрепить фото', exact: true });
    await photoLogin.click();
    await expect(page).toHaveURL(/\/login\?/);
    await expect.poll(() => new URL(page.url()).searchParams.get('next')).toBe('/me/chats/assistant');
    await page
      .getByRole('link', { name: 'Зарегистрироваться', exact: true })
      .click();
    await page.getByLabel('Имя', { exact: true }).fill('Новый ученик');
    await page
      .getByLabel('Почта', { exact: true })
      .fill('catalog-assistant-test@example.test');
    await page
      .getByLabel('Пароль', { exact: true })
      .fill('Complex-test-pass-02');
    await page
      .getByLabel('Повторите пароль', { exact: true })
      .fill('Complex-test-pass-02');
    await page.getByText('Принимаю правила регистрации', { exact: true }).click();
    await expect(page.getByRole('checkbox')).toBeChecked();
    await page.locator('main button[type=submit]').click();
    await expect(page).toHaveURL(/\/me\/chats\/assistant$/);
    await expect(
      page.locator('main .as-head').getByText('ИИ-помощник', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' })).toBeVisible();
    // Serving a photo is intentionally unavailable in the static demo; real Django covers it in assistant-photo.spec.
    await expect(page.getByRole('button',{name:'Прикрепить фото задания'})).toHaveCount(0);
  });

  test('TR-011: readiness disappears at the exact expiration without navigation', async ({
    page,
  }) => {
    await page.clock.install();
    await login(page, 'student');
    await page.goto('/teachers');
    await expect(page.locator('a.tc').first()).toBeVisible();
    await page.evaluate(() => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      state.learning ??= { records: [], shares: [], ready: {}, materials: {} };
      state.learning.ready['ekaterina-morozova'] = new Date(
        Date.now() + 5000,
      ).toISOString();
      localStorage.setItem(key, JSON.stringify(state));
    });
    await page.goto('/ready');
    await expect(
      page.getByRole('link', { name: 'Написать в чат', exact: true }),
    ).toBeVisible();
    const remaining = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('toprepet-mock-v5')!);
      return (
        new Date(state.learning.ready['ekaterina-morozova']).getTime() -
        Date.now()
      );
    });
    await page.clock.runFor(Math.max(0, remaining - 250));
    await expect(
      page.getByRole('link', { name: 'Написать в чат', exact: true }),
    ).toBeVisible();
    await page.clock.runFor(500);
    await expect(
      page.getByText('Сейчас нет свободных репетиторов', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Написать в чат', exact: true }),
    ).toHaveCount(0);
  });

  test('TR-012/TR-013/TR-015: compare hourly rates and keep the selected subject', async ({
    page,
  }) => {
    await login(page, 'student');
    await page.goto('/teachers');
    await expect(page.locator('a.tc').first()).toBeVisible();
    await page.evaluate(() => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      const tutor = state.tutors.find(
        (item: { id: string }) => item.id === 'ekaterina-morozova',
      );
      tutor.subjects = ['Математика', 'Физика'];
      tutor.durations = [90];
      localStorage.setItem(key, JSON.stringify(state));
    });
    await page.goto('/teachers?subject=Физика&priceMax=1200');
    const card = page.locator('a.tc[href*="ekaterina-morozova"]');
    await expect(card).toContainText(/1\s800\s₽ за 1,5 часа · 1\s200\s₽\/ч/u);
    await card.click();
    await expectProfileScheduleOpen(page);
    await expect(
      page.locator('.trh-pf-booking').getByLabel('Предмет'),
    ).toHaveValue('Физика');
    await expect(page.locator('.trh-pf-subjects')).toHaveText('Математика · Физика');
    await expect(page.locator('.profile-fee > span')).toHaveText('за 1,5 часа');
    await expect(page.locator('.profile-fee > b')).toHaveText('1 800 ₽');
    await expect(
      page.getByText('Для сравнения в каталоге:', { exact: false }),
    ).toContainText('1 200 ₽ за 60 минут');
    await expect(page.getByRole('region',{name:'Отзывы',exact:true}).getByText('5,0 из 5', { exact: true })).toBeVisible();
    await expect(
      page.getByText(/После занятий стало легче говорить/),
    ).toBeVisible();
  });

  test('TR-018: return from the 17th card restores loaded results, scroll and focus', async ({
    page,
    isMobile,
  }) => {
    await login(page, 'student');
    await page.goto('/teachers');
    await expect(page.locator('a.tc').first()).toBeVisible();
    await page.evaluate(() => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      const seed = state.tutors[0];
      state.tutors.push(
        ...Array.from({ length: 22 }, (_, i) => ({
          ...seed,
          id: 'catalog-test-' + i,
          name: 'Тестовый репетитор ' + i,
        })),
      );
      localStorage.setItem(key, JSON.stringify(state));
    });
    await page.reload();
    const region = page.getByRole('region', {
      name: 'Преподаватели',
      exact: true,
    });
    const cards = region.locator('a.tc');
    for (let i = 0; i < 4; i++) {
      await cards.last().scrollIntoViewIfNeeded();
      if ((await cards.count()) >= 17) break;
      await page.waitForTimeout(300);
    }
    const card = cards.nth(16);
    await card.scrollIntoViewIfNeeded();
    const scroll = await page.evaluate(() => scrollY);
    const id = await card.getAttribute('data-tutor-id');
    await card.click();
    await expect(page).toHaveURL(new RegExp(`/teachers/${id}/`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (isMobile)
      await page.getByRole('button', { name: 'Назад', exact: true }).click();
    else
      await page
        .getByRole('link', { name: 'Все преподаватели', exact: true })
        .click();
    await expect(card).toHaveAttribute('data-tutor-id', id!);
    await expect(card).toBeFocused();
    await expect
      .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - scroll))
      .toBeLessThan(3);
  });

  test('TR-014: changing the calendar day clears the invisible selection', async ({
    page,
  }) => {
    await page.goto('/teachers/ekaterina-morozova');
    await expectProfileScheduleOpen(page);
    const calendar = page.locator('.trh-pf-calendar');
    const tabs = calendar.getByRole('tab');
    await expect(tabs.nth(1)).toBeVisible();
    const book = page.getByRole('link', {
      name: 'Записаться на урок',
      exact: true,
    });
    const requestedStart = async () =>
      new URL((await book.getAttribute('href'))!, page.url()).searchParams.get(
        'start',
      );
    await calendar.locator('.slot').first().click();
    expect(await requestedStart()).not.toBeNull();
    await tabs.nth(1).click();
    expect(await requestedStart()).toBeNull();
    await expect(calendar.locator('.slot[aria-pressed=true]')).toHaveCount(0);
  });
});

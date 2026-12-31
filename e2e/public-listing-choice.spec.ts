import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { login } from './helpers';

const id = 'ekaterina-morozova';
const subject = 'Информатика';
const title = 'Практическое занятие по выбранному предмету';
const longIntro = 'Сначала обсуждаем цель занятия и разбираем задачу вместе. '
  .repeat(16)
  .trimEnd();
const words = [
  'Математика',
  'История',
  'Физика',
  'Химия',
  'Литература',
  'Английский язык',
  'Информатика',
];
const query = '/teachers/?' + new URLSearchParams({ subject });
const proof = process.env.TOPREPET_LISTING_PROOF;
const snap = async (page: Page, info: TestInfo, name: string) => {
  if (!proof) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: `${proof}/${info.project.name}-${name}.png`,
    animations: 'disabled',
  });
};
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(
    !!process.env.E2E_API_URL ||
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),
    'Локальные синтетические данные',
  );
  await page.route(
    (url) => /^https?:$/.test(url.protocol) && url.origin !== baseURL,
    (route) => route.abort(),
  );
  await page.clock.setFixedTime(new Date('2026-12-21T13:00:00Z'));
  await login(page, 'student');
  await page.evaluate(
    ({ id, words, title }) => {
      const key = 'toprepet-mock-v5';
      const s = JSON.parse(localStorage.getItem(key)!);
      const t = s.tutors.find((v: { id: string }) => v.id === id);
      s.sessionUserId = null;
      Object.assign(t, {
        subjects: words,
        experience: '',
        headline: title,
        intro: '',
        durations: [60],
        introMinutes: 20,
        photoSrcSet: '/fixture-card-image-missing.webp 1x',
      });
      s.weeks[id] = {
        days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          weekday,
          intervals: [],
        })),
      };
      s.exceptions[id] = [];
      s.learning ??= { records: [], shares: [], ready: {}, materials: {} };
      s.learning.ready[id] = '2026-12-21T15:00:00Z';
      localStorage.setItem(key, JSON.stringify(s));
    },
    { id, words, title },
  );
  await page.route('**/fixture-card-image-missing.webp', (r) =>
    r.fulfill({ status: 404 }),
  );
});

test('Карточка сравнения сохраняет портрет, показывает подходящий предмет и не придумывает стаж', async ({
  page,
}, info) => {
  await page.goto(query);
  const card = page.locator(`a[data-tutor-id="${id}"]`);
  // The first paint may contain the static, unfiltered catalog. Wait for the
  // fixture's unique headline before asserting live list state or photo data.
  await card.getByText(title, { exact: true }).waitFor();
  await expect(
    page.getByRole('region', { name: 'Преподаватели', exact: true }),
  ).toHaveAttribute('aria-busy', 'false');
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('img')).toBeVisible();
  await expect
    .poll(() =>
      card
        .locator('img')
        .evaluateAll((imgs) =>
          imgs.some(
            (img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0 && !img.srcset,
          ),
        ),
    )
    .toBe(true);
  await expect(card.locator('.tutor-card-experience')).toHaveCount(0);
  await expect(card.locator('.tutor-card-subject-tag').first()).toHaveText(
    subject,
  );
  await expect(card.locator('.tutor-card-subject-tag')).toHaveText([subject, 'Математика', 'История']);
  await expect(card.locator('.tutor-card-subject-overflow')).toHaveCount(0);
  await expect(card.locator('.tutor-card-subject')).toHaveAttribute('title', /Английский язык/);
  await snap(page, info, 'list');
  await card.click();
  await expect(page.locator('#tutor-name')).toBeVisible();
  await expect(page.locator('.trh-pf-intro')).toHaveText(title);
  await snap(page, info, 'headline');
});

test('Нет времени на обычный урок: остаются чат и отдельное знакомство', async ({
  page,
}, info) => {
  await page.goto('/teachers/' + id + '/');
  const contact = page.getByRole('complementary', {name:'Связь с преподавателем'});
  const empty = contact.getByRole('status');
  await expect(empty).toHaveText('Нет свободного времени на ближайшие 14 дней. Напишите преподавателю, чтобы договориться.');
  await expect(contact.getByRole('link', {name:'Бесплатное знакомство'})).toHaveCount(0);
  // Only a genuinely available short interval should offer an introduction.
  await page.evaluate(id => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    for (const day of state.weeks[id].days) day.intervals = [{from:'18:00', to:'18:30'}];
    localStorage.setItem(key,JSON.stringify(state));
  }, id);
  await page.reload();
  await expect(empty).toContainText(/На урок длительностью 60.минут нет времени/);
  const ask = contact.getByRole('button', {name:'Написать',exact:true});
  await ask.scrollIntoViewIfNeeded();
  await expect(
    page.getByRole('link', { name: 'Записаться на урок' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Бесплатное знакомство' }),
  ).toHaveCount(1);
  await snap(page, info, 'schedule');
  await ask.click();
  const destination = '/me/chats/new?tutor=' + id;
  await expect(page).toHaveURL(url => url.pathname + url.search === destination);
  const draft = 'Когда удобно встретиться?';
  await page.getByRole('textbox', {name:'Ваше сообщение'}).fill(draft);
  await page.getByRole('button', {name:'Войти и продолжить'}).click();
  await expect(page).toHaveURL(url => {
    const next = new URL(url.searchParams.get('next') ?? '/', url.origin);
    return url.pathname === '/login' && next.origin === url.origin &&
      next.pathname === '/me/chats/new' && next.searchParams.get('tutor') === id &&
      Boolean(next.searchParams.get('draft')) && !decodeURIComponent(next.search).includes(draft);
  });
});

test('Выбранный предмет сохраняется при отправке ссылки, полная биография доступна по требованию', async ({
  page,
}, info) => {
  await page.evaluate(
    ({ id, longIntro }) => {
      const key = 'toprepet-mock-v5',
        s = JSON.parse(localStorage.getItem(key)!);
      s.tutors.find((t: { id: string }) => t.id === id).intro = longIntro;
      localStorage.setItem(key, JSON.stringify(s));
    },
    { id, longIntro },
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('Недоступно')) },
    });
  });
  await page.goto('/teachers/' + id + '/?' + new URLSearchParams({ subject }));
  const bio = page.locator('.trh-pf-intro');
  await bio.filter({ hasText: 'обсуждаем цель' }).waitFor();
  await expect(bio).toContainText('обсуждаем цель');
  await bio.scrollIntoViewIfNeeded();
  const more = page.getByRole('button', { name: 'Читать полностью' });
  expect((await bio.innerText()).length).toBeLessThan(260);
  await expect(more).toBeVisible();
  await snap(page, info, 'bio');
  await more.click();
  await expect(bio).toHaveText(longIntro);
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await page
    .getByRole('button', { name: 'Поделиться', exact: true })
    .filter({ visible: true })
    .first()
    .click();
  const input = page.getByLabel('Скопируйте ссылку');
  await expect(input).toBeVisible();
  expect(new URL(await input.inputValue()).searchParams.get('subject')).toBe(
    subject,
  );
  await snap(page, info, 'share');
});

test('Анкета из списка готовых помочь возвращает к тому же списку', async ({
  page,
}, info) => {
  await page.goto('/ready');
  await page.locator(`a[data-tutor-id="${id}"]`).click();
  await expect(page.locator('#tutor-name')).toBeVisible();
  if ((page.viewportSize()?.width ?? 1440) > 760) {
    await page.locator('.trh-pf-backwrap .trk-back').click();
  } else {
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
  }
  await expect(page).toHaveURL(/\/ready\/?$/);
  await page.getByRole('main').locator('h1').waitFor();
  await snap(page, info, 'return');
});

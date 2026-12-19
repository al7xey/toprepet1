import { expect, test, type Page } from '@playwright/test';
import type { Conversation, Message, Slot, Tutor, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

const api = process.env.E2E_API_URL?.replace(/\/$/, '');
const local = (url?: string) => !!url && new URL(url).hostname === '127.0.0.1';
test.beforeEach(({ baseURL }) => test.skip(!local(api) || !local(baseURL), 'Только локальные синтетические данные'));
const longName = 'Александра-Екатерина Константинопольская Александровна';
const time = '2026-01-15T10:00:00Z';
const student: User = { id: 's', role: 'student', name: 'Проверочный ученик', email: 'student@example.invalid', emailVerified: true, onboarded: true, timezone: 'Europe/Moscow' };
const owner: User = { ...student, id: 'u', role: 'tutor', tutorId: 'teacher', name: 'Проверочный репетитор' };
const chat: Conversation = { id: 'layout', peerName: longName, peerPhoto: null, peerRole: 'student', lastMessage: '', updatedAt: time, unread: 0, tutorId: owner.id, studentId: student.id };
const teacher: Tutor = { id: 'teacher', name: longName, photo: '', headline: 'Подготовка к итоговой аттестации', subjects: ['Русский язык', 'Подготовка к международным экзаменам'], cardSubjects: 'Русский язык / Подготовка к международным экзаменам', helpTopics: [], experience: '5 лет', intro: 'Описание анкеты', approach: 'Подход', achievements: [], price: 2000, studentPrice: 2000, introMinutes: 30, rating: null, reviewsCount: 0, status: 'published', timezone: 'Europe/Moscow', durations: [45, 60, 90] };
const phrase = 'Формат занятия можно уточнить здесь. ';
const last = 'Последнее сообщение для проверки';
const messages: Message[] = [...Array.from({ length: 7 }, (_, i): Message => ({ id: 'm' + i, conversationId: chat.id, kind: 'text', text: phrase.repeat(2) + i, authorId: i % 2 ? student.id : owner.id, at: `2026-01-15T10:0${i}:00Z` })),
  { id: 'last', conversationId: chat.id, kind: 'text', text: last, authorId: owner.id, at: '2026-01-15T10:09:00Z' }];
const slots: Slot[] = Array.from({ length: 14 }, (_, day) => [9, 11, 13, 16, 19].map((hour) => ({ start: new Date(Date.UTC(2030, 0, 12 + day, hour)).toISOString(), available: true }))).flat();
const viewport = (page: Page) => page.viewportSize() ?? { width: 1440, height: 900 };
const view = (page: Page) => page.goto('/tutor/chats/' + chat.id);

async function stub(page: Page, user: User, fail = false) {
  await page.route(api + '/**', async (route) => {
    const path = route.request().url().slice(api!.length).split('?')[0];
    if (path === '/auth/me') return route.fulfill({ json: user });
    if (path === '/me/conversations') return route.fulfill({ json: [chat] });
    if (path === '/conversations/' + chat.id) return route.fulfill({ json: chat });
    if (path === '/conversations/' + chat.id + '/messages') {
      if (fail) return route.fulfill({ status: 503, json: { message: 'Не удалось загрузить сообщения.' } });
      return route.fulfill({ json: messages });
    }
    if (path === '/tutors/' + teacher.id) return route.fulfill({ json: teacher });
    if (path === '/tutors/' + teacher.id + '/slots') return route.fulfill({ json: slots });
    return route.fulfill({ json: [] });
  });
  return () => { fail = false; };
}

for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1024, height: 420 }, { width: 1440, height: 900 }]) {
  test(`ошибка загрузки чата и кнопка вне шапки: ${size.width}×${size.height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Размер окна задаётся явно');
    await page.setViewportSize(size);
    const recoverMessages = await stub(page, owner, true);
    await view(page);
    const header = page.locator('.tg-head');
    const retry = page.getByRole('button', { name: 'Повторить загрузку сообщений' });
    const error = page.getByRole('alert').getByText('Не удалось загрузить сообщения.');
    await expect(error).toBeVisible();
    const headerBottom = await header.evaluate((e) => e.getBoundingClientRect().bottom);
    expect(await error.evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThan(headerBottom);
    expect(await retry.evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThan(headerBottom);
    recoverMessages();
    await retry.click();
    await expect(page.getByRole('log').getByText(last)).toBeInViewport();
    await expectNoHorizontalScroll(page);
  });
}

for (const size of [{ width: 320, height: 568, visible: 235 }, { width: 390, height: 844, visible: 320 }]) {
  test(`клавиатура не накрывает шапку и последнее сообщение в чате: ${size.width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'Нужен контекст мобильного браузера');
    await page.setViewportSize(size);
    await stub(page, owner);
    await view(page);
    const log = page.getByRole('log');
    await expect(log.getByText(last)).toBeInViewport();
    await log.getByRole('button', { name: 'Действия с сообщением' }).last().press('Enter');
    await page.getByRole('menuitem', { name: 'Ответить' }).press('Enter');
    const draft = (phrase.repeat(2) + '\n').repeat(8);
    const field = page.getByRole('textbox', { name: 'Сообщение', exact: true });
    await field.fill(draft);
    await page.evaluate((height) => {
      const visual = window.visualViewport!;
      Object.defineProperty(visual, 'height', { configurable: true, get: () => height });
      visual.dispatchEvent(new Event('resize'));
    }, size.visible);
    await expect(page.locator('.tg-main')).toHaveClass(/keyboard-open/);
    await expect.poll(async () => page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const header = rect('.tg-head');
      const log = rect('.tg-thread');
      const composer = rect('.tg-compose');
      const last = rect('.tg-fragment:last-child');
      return header.bottom <= log.top + 1 && log.bottom <= composer.top + 1
        && composer.bottom <= window.visualViewport!.height + 1 && last.bottom <= log.bottom + 1 && last.top >= log.top - 1;
    })).toBe(true);
    await expect(field).toHaveValue(draft);
    await expect(field).toBeFocused();
    await expectNoHorizontalScroll(page);
  });
}

for (const size of [{ width: 1024, height: 420 }, { width: 1440, height: 900 }]) {
  test(`меню из четырёх пунктов целиком помещается у нижнего края: ${size.width}×${size.height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'На телефоне это шторка');
    await page.setViewportSize(size);
    await stub(page, owner);
    await view(page);
    const messages = page.getByRole('log');
    await expect(messages.getByText(last)).toBeInViewport();
    await messages.getByRole('button', { name: 'Действия с сообщением' }).last().press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveCount(4);
    const menuBounds = await menu.boundingBox();
    expect(menuBounds!.y + menuBounds!.height).toBeLessThanOrEqual(viewport(page).height - 7);
    await expect(menu.getByRole('menuitem', { name: 'Удалить' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
  });
}

for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
  test(`кольцо крайней даты видно после перехода из анкеты: ${size.width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'Проверяется прокручиваемая полоса дня');
    await page.setViewportSize(size);
    await stub(page, student);
    await page.goto('/teachers/' + teacher.id + '/');
    const open = page.getByRole('link', { name: 'Записаться на урок', exact: true });
    await open.first().click();
    await expect(page).toHaveURL(/\/book\/teacher/);
    const dates = page.getByRole('tablist', { name: 'День' });
    const active = dates.getByRole('tab', { selected: true });
    await active.press('End');
    await expect(dates.getByRole('tab').last()).toBeFocused();
    await expect.poll(async () => await active.evaluate((button) => {
      const style = getComputedStyle(button);
      const width = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
      const rect = button.getBoundingClientRect();
      const strip = button.parentElement!.getBoundingClientRect();
      return Math.min(rect.left - strip.left, strip.right - rect.right, rect.top - strip.top, strip.bottom - rect.bottom) >= width;
    })).toBe(true);
    await expectNoHorizontalScroll(page);
  });
}

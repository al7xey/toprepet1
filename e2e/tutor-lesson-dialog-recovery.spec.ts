import { expect, test, type Page } from '@playwright/test';
import type { Lesson, Slot, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const apiOrigin = process.env.E2E_API_URL;
const tutor: User = {
  id: 'u-dialog',
  tutorId: 't-dialog',
  role: 'tutor',
  name: 'Проверочный репетитор',
  email: 'lesson-dialog@example.invalid',
  emailVerified: true,
  timezone: 'Europe/Moscow',
  onboarded: true,
};
const day = '2030-01-15T';
const lesson: Lesson = {
  id: 'l-dialog',
  kind: 'intro',
  tutorId: 't-dialog',
  tutorName: tutor.name,
  tutorPhoto: '',
  studentId: 's-dialog',
  studentName: 'Проверочный ученик',
  subject: 'Математика',
  start: day + '10:00:00Z',
  durationMin: 30,
  status: 'confirmed',
  price: 0,
  tutorPrice: 0,
  payment: 'none',
};
const slotTimes = [day + '11:00:00Z', day + '12:00:00Z'];
const allSlots: Slot[] = slotTimes.map((start) => ({ start, available: true }));
const details = '/lessons/' + lesson.id;

type Respond = (data?: unknown, status?: number) => Promise<void>;
async function apiFor(page: Page, handle: (path: string, method: string, body: unknown, respond: Respond) => Promise<void>) {
  await page.route((url) => url.origin === new URL(apiOrigin!).origin, async (route) => {
    const headers = {
      'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'Content-Type',
      'access-control-allow-methods': 'POST, GET, OPTIONS',
    };
    const respond: Respond = (json, status = 200) =>
      json === undefined ? route.fulfill({ status, headers }) : route.fulfill({ json, status, headers });
    const method = route.request().method();
    if (method === 'OPTIONS') return respond(undefined, 204);
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/me') return respond(tutor);
    return handle(path, method, route.request().postDataJSON(), respond);
  });
}

test.describe('Карточка урока репетитора: восстановление диалогов', () => {
  test.skip(!apiOrigin, 'Требуется HTTP-сборка; ответы подменены, реальные уроки не меняются');

  test('Отмена: причина заморожена, старой ошибки нет при новом открытии, подтверждённый итог восстанавливается', async ({ page }) => {
    const posted: unknown[] = [];
    let release!: () => void;
    const pending = new Promise<void>((ready) => { release = ready; });
    let persisted = lesson;
    await apiFor(page, async (path, method, body, respond) => {
      if (path === details && method === 'GET') return respond(persisted);
      if (path === details + '/cancel' && method === 'POST') {
        posted.push(body);
        if (posted.length === 1) {
          await pending;
          return respond({ message: 'Временный сбой отмены' }, 503);
        }
        // The second response fails after the operation is saved.
        persisted = { ...lesson, status: 'cancelled', cancelReason: 'Заболел(а)' };
        return respond({ message: 'Потерян ответ отмены' }, 503);
      }
      return respond([]);
    });
    await page.goto('/tutor' + details);
    const opener = page.getByRole('main').getByRole('button', { name: 'Отменить урок', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Отменить урок?' });
    await opener.press('Enter');
    const cause = dialog.getByRole('button', { name: 'Не получается в это время', exact: true });
    const alternate = dialog.getByRole('button', { name: 'Заболел(а)', exact: true });
    const back = dialog.getByRole('button', { name: 'Не отменять', exact: true });
    const confirm = dialog.getByRole('button', { name: 'Отменить урок', exact: true });
    await cause.click();
    const seen = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith(details + '/cancel'));
    await confirm.press('Enter');
    try {
      await seen;
      await expect(back).toBeDisabled();
      await expect(cause).toBeDisabled();
      await expect(alternate).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
    } finally { release(); }

    await expect(dialog.getByRole('alert')).toHaveText('Временный сбой отмены');
    await expect(cause).toHaveAttribute('aria-pressed', 'true');
    await back.press('Enter');
    await expect(opener).toBeFocused();
    await opener.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(confirm).toBeDisabled();
    await alternate.click();
    await confirm.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Урок отменён: Заболел(а).')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(page.getByRole('main').getByRole('link', { name: 'Уроки' })).toHaveAttribute('href', '/tutor/lessons?scope=past');
    expect(posted).toEqual([{ reason: 'Не получается в это время' }, { reason: 'Заболел(а)' }]);
    await expectNoHorizontalScroll(page);
  });

  test('Перенос: сбой загрузки не выглядит как пустое расписание; занятый слот нельзя отправить повторно', async ({ page }) => {
    const posted: unknown[] = [];
    let failed = true;
    let conflict = false;
    let release!: () => void;
    const pending = new Promise<void>((ready) => { release = ready; });
    await apiFor(page, async (path, method, body, respond) => {
      if (path === details) return respond(lesson);
      if (path === '/tutors/' + tutor.tutorId + '/slots') {
        if (failed) return respond({ message: 'Временный сбой расписания' }, 503);
        return respond(conflict ? allSlots.slice(1) : allSlots);
      }
      if (path === details + '/move' && method === 'POST') {
        posted.push(body);
        if (posted.length === 1) {
          await pending;
          conflict = true;
          return respond({ message: 'Это время недоступно. Выберите другое.', code: 'slot_taken' }, 409);
        }
        return respond({ ...lesson, moveProposal: { start: slotTimes[1], by: 'tutor' } });
      }
      return respond([]);
    });
    await page.goto('/tutor' + details);
    const opener = page.getByRole('button', { name: 'Предложить перенос' });
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Предложить перенос' });
    await expect(dialog.getByRole('alert')).toContainText('Не удалось загрузить свободное время');
    await expect(dialog.getByText(/Свободного времени на ближайшие дни нет/)).toHaveCount(0);
    failed = false;
    await dialog.getByRole('button', { name: 'Повторить' }).press('Enter');
    const slots = dialog.locator('.slot');
    await expect(slots).toHaveCount(2);
    await slots.first().click();
    const submit = dialog.getByRole('button', { name: 'Предложить это время' });
    const seen = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith(details + '/move'));
    await submit.press('Enter');
    try {
      await seen;
      await expect(slots.first()).toBeDisabled();
      await expect(slots.last()).toBeDisabled();
      await expect(slots.first()).toHaveAttribute('aria-pressed', 'true');
    } finally { release(); }
    await expect(dialog.getByRole('alert')).toHaveText('Это время недоступно. Выберите другое.');
    await expect(slots).toHaveCount(1);
    await expect(slots.first()).toHaveAttribute('aria-pressed', 'false');
    await expect(submit).toBeDisabled();
    await slots.first().click();
    await submit.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/Вы предложили перенести урок на/)).toBeVisible();
    await expect(opener).toBeFocused();
    expect(posted).toEqual(slotTimes.map((start) => ({ start })));
    await expectNoHorizontalScroll(page);
  });
});

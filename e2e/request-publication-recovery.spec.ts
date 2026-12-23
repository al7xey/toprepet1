import { expect, test } from '@playwright/test';
import type { CreateRequestInput, StudyRequest, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const apiOrigin = process.env.E2E_API_URL;
const student: User = {
  id: 's-publish',
  role: 'student',
  name: 'Проверочный ученик',
  email: 'publish@example.invalid',
  emailVerified: true,
  timezone: 'Europe/Moscow',
  onboarded: true,
};

test('Во время публикации отправляемые поля неизменны, после сбоя можно исправить заявку', async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 640, height: 319 });
  test.skip(!apiOrigin, 'Требуется HTTP-сборка; ответы подменены, реальные заявки не создаются');
  const posts: CreateRequestInput[] = [];
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  let published: StudyRequest | undefined;
  await page.route((url) => url.origin === new URL(apiOrigin!).origin, async (route) => {
    const headers = {
      'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'Content-Type',
      'access-control-allow-methods': 'POST, GET, OPTIONS',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/me') return route.fulfill({ json: student, headers });
    if (path === '/requests' && route.request().method() === 'POST') {
      const input = route.request().postDataJSON() as CreateRequestInput;
      posts.push(input);
      if (posts.length === 1) {
        await delayed;
        return route.fulfill({ json: { message: 'Не удалось сохранить заявку. Попробуйте ещё раз.' }, status: 503, headers });
      }
      published = {
        ...input,
        id: 'r-recovery',
        studentId: student.id,
        studentName: student.name,
        subject: input.subjects.join(', '),
        status: 'open',
        createdAt: new Date().toISOString(),
        expiresAt: new Date().toISOString(),
        responsesCount: 0,
      };
      return route.fulfill({ json: published, status: 201, headers });
    }
    if (path === '/requests/r-recovery') return route.fulfill({ json: published, headers });
    return route.fulfill({ json: [], headers });
  });

  await page.goto('/me/requests/new');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const name of ['Математика', '5–9 класс', 'Домашние задания']) await button(name).click();
  await button('Выходные').click();
  const description = page.getByRole('textbox', { name: 'Описание задачи' });
  const min = page.getByRole('spinbutton', { name: 'От, ₽' });
  const max = page.getByRole('spinbutton', { name: 'До, ₽' });
  const publish = button('Опубликовать');
  const original = 'Нужно повторить дроби.';
  await min.fill('1500');
  await max.fill('1200');
  await description.fill(original);
  await publish.click();
  const budgetError = /Нижняя граница не должна превышать верхнюю/;
  await expect(min).toHaveAccessibleDescription(budgetError);
  await expect(max).toHaveAccessibleDescription(budgetError);
  await expect(min).toBeFocused();
  expect(posts).toHaveLength(0);
  await max.fill('2000');
  const duration = page.getByRole('combobox', { name: 'Длительность урока для бюджета' });
  await duration.selectOption('45');

  const started = page.waitForRequest((req) => req.method() === 'POST' && new URL(req.url()).pathname === '/requests');
  await publish.press('Enter');
  try {
    await started;
    await expect(button('Публикуем заявку…')).toBeDisabled();
    await expect(page.getByRole('status').filter({ hasText: 'Публикуем заявку…' })).toBeVisible();
    for (const name of ['Математика', '5–9 класс', 'Домашние задания']) {
      await expect(button(name)).toBeDisabled();
      await expect(button(name)).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(duration).toBeDisabled();
    await expect(duration).toHaveValue('45');
    await expect(button('Выходные')).toBeDisabled();
    await expect(min).toBeDisabled();
    await expect(max).toBeDisabled();
    await expect(description).toBeDisabled();
    await expect(description).toHaveValue(original);
  } finally { release(); }

  const alert = page.getByRole('alert').filter({ hasText: 'Не удалось сохранить заявку' });
  await expect(alert).toBeVisible();
  await expect(alert.locator('xpath=..')).toBeFocused();
  await expect(description).toBeEnabled();
  await expect(description).toHaveValue(original);
  // A recoverable failure must not leave the retry behind a dock destination.
  const center = async () => publish.evaluate(el => {
    const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    return { x, y, receives: el.contains(document.elementFromPoint(x, y)) };
  });
  // First assert the untouched post-error state. Pressing Tab first can scroll
  // a hidden retry into view, and used to conceal the failed pointer action.
  await expect.poll(async () => (await center()).receives).toBe(true);
  await page.keyboard.press('Tab');
  await expect(publish).toBeFocused();
  await expect(min).toHaveValue('1500');
  await expect(max).toHaveValue('2000');
  await expect(duration).toHaveValue('45');
  await expect(button('Выходные')).toHaveAttribute('aria-pressed', 'true');
  const updated = 'Нужно повторить дроби и проценты.';
  await description.fill(updated);
  await expect(alert).toHaveCount(0);
  await publish.focus();
  await expect.poll(async () => (await center()).receives).toBe(true);
  const point = await center();
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await expect(page.getByRole('heading', { name: 'Ваша заявка' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(updated, { exact: true })).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[0]).toMatchObject({ subjects: ['Математика'], level: '5–9 класс',
    goal: 'Домашние задания', budgetMin: 1500, budgetMax: 2000, budgetDurationMin: 45,
    schedule: ['Выходные'], description: original });
  expect(posts[1]).toEqual({ ...posts[0], description: updated });
  await expectNoHorizontalScroll(page);
});

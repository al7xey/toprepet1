import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const capture = process.env.TOPREPET_HISTORY_FOCUS_CAPTURE;

const layouts = [
  { width: 1024, height: 768, project: 'desktop' },
  { width: 1440, height: 900, project: 'desktop' },
  { width: 390, height: 844, project: 'phone' },
] as const;

for (const { width, height, project } of layouts) {
  test(`история обучения: фильтр держит клавиатурный фокус, ${width}×${height}`, async ({ page, baseURL }, info) => {
    test.skip(info.project.name !== project, 'Проект задаёт мышь или сенсорный ввод');
    test.skip(Boolean(process.env.E2E_API_URL), 'Только синтетические записи локального демо');
    await page.setViewportSize({ width, height });
    const origin = new URL(baseURL!).origin;
    await page.route('**/*', (route) => new URL(route.request().url()).origin === origin && route.request().method() === 'GET' ? route.continue() : route.abort());
    await login(page, 'student');
    await page.evaluate(() => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      if (state.sessionUserId !== 'u-student') throw new Error('Ожидался локальный ученик');
      const lesson = state.lessons.find((item: { id: string }) => item.id === 'l-4');
      const base = { lessonStart: lesson.start, updatedAt: lesson.start, tutorId: lesson.tutorId, tutorName: 'Тестовый репетитор', studentId: state.sessionUserId,
        difficulties: '', nextTask: '', taskStatus: 'none', studentAnswer: '', tutorFeedback: '', plan: '', planShared: false };
      state.learning = { records: [
        { ...base, id: 'check-english', lessonId: 'l-4', subject: 'Английский язык', covered: 'Синтетическая запись: времена английского языка.' },
        { ...base, id: 'check-math', lessonId: 'l-5', subject: 'Математика', covered: 'Синтетическая запись: линейные уравнения.' },
      ], ready: {}, materials: {}, shares: [] };
      localStorage.setItem(key, JSON.stringify(state));
    });
    await page.goto('/me/history');
    const filters = page.getByRole('group', { name: 'Предмет', exact: true });
    const english = filters.getByRole('button', { name: 'Английский язык', exact: true });
    const math = filters.getByRole('button', { name: 'Математика', exact: true });
    const all = filters.getByRole('button', { name: 'Все предметы', exact: true });
    const cards = page.locator('.lh-record');
    await filters.waitFor({ state: 'visible' });
    await expect(cards).toHaveCount(2);
    await english.press('Enter');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('времена английского языка');
    await expect(english).toHaveAttribute('aria-pressed', 'true');
    const keptFocus = await english.evaluate((button) => button === document.activeElement);
    await page.keyboard.press('Tab');
    if (capture) await page.screenshot({ path: `${capture}-${width}x${height}-tab-next.png` });
    expect(keptFocus, 'Фильтр не должен исчезать из DOM при загрузке записей').toBe(true);
    await expect(math).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(cards.first()).toContainText('линейные уравнения');
    await expect(math).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(english).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(all).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(cards).toHaveCount(2);
    await expect(all).toBeFocused();
    await expectNoHorizontalScroll(page);
  });
}

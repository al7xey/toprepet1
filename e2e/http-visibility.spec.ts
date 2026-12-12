import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.skip(!process.env.E2E_API_URL, 'Нужна HTTP-сборка с тестовым Django');

test('до ответа API нет демо-анкет ни в выдаче, ни на странице преподавателя', async ({ page }) => {
  for (const path of ['/', '/for-repetitor', '/teachers', '/teachers/ekaterina-morozova/']) {
    const profile = path.startsWith('/teachers/');
    const endpoint = (url: URL) => url.pathname === (profile ? '/tutors/ekaterina-morozova' : '/tutors');
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route(endpoint, async (route) => {
      await pending;
      await route.fulfill(profile ? { status: 404, json: { message: 'Анкета недоступна' } } : { json: { items: [], total: 0, nextCursor: null } });
    });
    try {
      await Promise.all([page.waitForRequest((request) => endpoint(new URL(request.url()))), page.goto(path)]);
      await expect(page.locator('a.tc, #tutor-name')).toHaveCount(0);
      await expect(page).not.toHaveTitle(/Морозова/);
    } finally {
      release();
    }
    await expect(page.getByText(profile ? 'Анкета не найдена' : path === '/teachers' ? 'Репетиторы не найдены' : 'Анкеты скоро появятся', { exact: true })).toBeVisible();
    await page.unroute(endpoint);
  }
  // With the stub removed the same URL must render the actual backend result.
  await page.reload();
  await expect(page.locator('#tutor-name')).toHaveText('Екатерина Морозова');
  await expect(page.getByRole('button', { name: 'Написать', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(/Морозова/);
  await expectNoHorizontalScroll(page);
});

test('невидимая анкета не даёт начать отклик даже при статусе published', async ({ page }) => {
  await login(page, 'tutor');
  await page.route('**/tutor/placement', (route) => route.fulfill({ json: { published: true, visible: false } }));
  await page.route('**/requests?status=open*', (route) => route.fulfill({ json: [{
    id: 'renewal-example', subject: 'Математика', level: '8 класс', goal: 'ОГЭ', description: 'Подготовиться',
    schedule: [], studentName: 'Ольга', createdAt: new Date().toISOString(), status: 'open', responsesCount: 0,
  }] }));
  await page.goto('/tutor/requests');
  await expect(page.locator('main').getByRole('link', { name: 'Размещение', exact: true })).toHaveAttribute('href', '/tutor/finance');
  await expect(page.getByRole('button', { name: 'Откликнуться' })).toBeDisabled();
});

import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
const title = 'Синтетическая авторская тема';
const subject = 'Математика';
const remoteOnly = { title, subject, subjectKey: 'math', slug: 'synthetic-author-topic' };

for (const failure of ['503', 'network'] as const) {
  test('частичная библиотека: сохраняет поиск и позволяет повторить после ' + failure, async ({ page, baseURL }, info) => {
    test.skip(!loopback.test(api ?? '') || !loopback.test(baseURL ?? ''), 'Только изолированный HTTP стенд.');
    let unavailable = false;
    let delayResponse: Promise<void> | undefined;
    await page.route(api + '/learn', async route => {
      await delayResponse;
      if (unavailable) {
        if (failure === 'network') return route.abort('failed');
        return route.fulfill({ status: 503, json: { detail: 'Temporary unavailable' } });
      }
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.fulfill({ response, json: [...await response.json(), remoteOnly] });
    });
    const path = '/learn/?' + new URLSearchParams({ subject, q: title });
    await page.goto(path);
    await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
    unavailable = true;
    await page.reload();
    const search = page.getByRole('searchbox', { name: 'Поиск по темам' });
    await expect(search).toHaveValue(title);
    await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(0);
    if (process.env.UX_EVIDENCE) {
      await page.screenshot({path:process.env.UX_EVIDENCE + '/'+failure+'-'+info.project.name+'.png', fullPage:true});
    }
    await expect(page.getByText('Доступны только встроенные темы. Остальные временно недоступны.')).toBeVisible();
    await expect(page.getByLabel('Предмет', { exact:true })).toHaveValue(subject);
    await expect(page.getByText('Темы не найдены', { exact:true })).toHaveCount(0);
    await expectNoHorizontalScroll(page);

    await search.fill('Линейные уравнения');
    const included = page.getByRole('link', { name: 'Линейные уравнения', exact:true });
    await expect(included).toHaveAttribute('href', /practice=library/);
    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    let release!: () => void;
    delayResponse = new Promise<void>(resolve => { release = resolve; });
    try {
      await retry.click();
      await expect(retry).toBeDisabled();
      await expect(included).toBeVisible();
      await expect(page.getByText('Проверяем доступность тем…')).toBeVisible();
    } finally {
      release();
      delayResponse = undefined;
    }
    await expect(retry).toBeEnabled();
    await expect(page.getByText('Доступны только встроенные темы. Остальные временно недоступны.')).toBeVisible();

    await search.fill(title);
    unavailable = false;
    await retry.click();
    await expect(page.getByRole('link', { name:title, exact:true })).toBeVisible();
    await expect(search).toHaveValue(title);
    await expect(page.getByLabel('Предмет', { exact:true })).toHaveValue(subject);
    await expect(page).toHaveURL(url => url.searchParams.get('q') === title && url.searchParams.get('subject') === subject);
    await expect(page.getByText('Доступны только встроенные темы. Остальные временно недоступны.')).toHaveCount(0);
  });
}

import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('помощь репетитору ведёт в его уроки, а не в кабинет ученика', async ({ context, page, baseURL }) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(!local.test(baseURL ?? '') || (!!api && !local.test(api)), 'Только изолированный локальный стенд');
  const app = new URL(baseURL!).origin;
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== app && url.origin !== api, route => route.abort());
  await login(page, 'tutor');
  await page.goto('/help');
  const help = page.getByRole('region', { name: 'Связаться с поддержкой' });
  await expect(help.getByRole('link', { name: 'Открыть мои уроки' })).toHaveAttribute('href', '/tutor/lessons');
  await expect(help.getByText('Сообщить о проблеме', { exact: false })).toHaveCount(0);
  await help.getByRole('link', { name: 'Открыть мои уроки' }).click();
  await expect(page).toHaveURL(/\/tutor\/lessons/);
});

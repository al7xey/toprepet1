import { expect, type Page } from '@playwright/test';

export const ACCOUNTS = {
  student: 'olga@mail.ru',
  tutor: 'ekaterina@toprepet.ru',
  admin: 'admin@toprepet.ru',
} as const;

/** Вход под тестовым аккаунтом; у демо-пользователей пароль «demo». */
export async function login(page: Page, role: keyof typeof ACCOUNTS | string, password = 'demo', navigationTimeout = 15_000) {
  const email = role in ACCOUNTS ? ACCOUNTS[role as keyof typeof ACCOUNTS] : role;
  await page.goto('/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.locator('main button[type=submit]').click();
  // Wait for the authenticated route bundle; do not retry the sign-in action.
  await expect(page).not.toHaveURL(/\/login/, { timeout: navigationTimeout });
}

/** Выход: сбрасываем сессию мока и открываем главную. */
export async function logout(page: Page) {
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key) ?? '{}');
    state.sessionUserId = null;
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/');
}

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 600;

/** Горизонтальной прокрутки быть не должно ни на одном экране. */
export async function expectNoHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'страница шире экрана').toBeLessThanOrEqual(0);
}

/** The profile is contact-first on every width. Exercise its visible disclosure. */
export async function openProfileSchedule(page: Page) {
  const toggle=page.getByRole('button',{name:'Расписание',exact:true});
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  if (await page.evaluate(()=>matchMedia('(pointer:coarse)').matches)) await toggle.tap();
  else await toggle.click();
  await expect(page.getByRole('button',{name:'Скрыть расписание',exact:true})).toHaveAttribute('aria-expanded','true');
  await expect(page.getByRole('region',{name:'Расписание занятий',exact:true})).toBeVisible();
}

/** Expected viewport-to-layout ratio; independent of the application's CSS. */
export async function desktopScale(page: Page): Promise<number> {
  return await page.evaluate(() => matchMedia('(min-width: 1200px) and (hover: hover) and (pointer: fine)').matches) ? 1.12 : 1;
}

/** Use the actual cabinet entry: desktop sidebar or the phone's overflow menu. */
export async function openAdminUtility(page: Page, name: 'Документы' | 'Метрики') {
  const menu = page.getByLabel('Администратор', { exact: true });
  await expect(menu).toBeVisible();
  const link = page.getByRole('link', { name, exact: true });
  if (!await link.isVisible()) await menu.click();
  await link.click();
}

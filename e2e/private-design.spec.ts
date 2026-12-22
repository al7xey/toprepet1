import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });
test.use({ timezoneId: 'Europe/Stockholm' });

// overflow:hidden скрывает ошибку от простой проверки ширины всего документа.
async function fits(control: Locator, parent: Locator) {
  await expect(control).toBeVisible();
  const bounds = await parent.boundingBox();
  if (!bounds) throw new Error('Контейнер не отображается');
  const actual = await control.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      overflow: node.scrollWidth - node.clientWidth,
    };
  });
  expect(actual.left).toBeGreaterThanOrEqual(bounds.x - 1);
  expect(actual.right).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
  expect(actual.overflow).toBeLessThanOrEqual(1);
}

async function visibleNames(page: Page) {
  const result = await new AxeBuilder({ page })
    .withRules(['label-content-name-mismatch'])
    .analyze();
  expect(
    result.violations.flatMap((rule) => rule.nodes.map((node) => node.target)),
  ).toEqual([]);
}

for (const role of ['student', 'tutor'] as const) {
  const prefix = role === 'tutor' ? '/tutor' : '/me';
  test(`${role}: время урока и название ссылки совпадают с подробностями вне МСК`, async ({
    page,
  }) => {
    await login(page, role);
    await page.goto(prefix + '/lessons');
    const card = page.locator('.trk-lesson').first();
    const label = card.locator('.lesson-when b');
    await expect(label).toHaveText(/\d{2}:\d{2} МСК$/);
    const when = await label.innerText();
    await fits(label, card);
    const link = card.locator('.trk-lesson-link');
    await expect(link).toHaveAccessibleName(new RegExp(when + '$'));
    await link.click();
    await expect(page.locator('.trk-pagehead .lead')).toContainText(when);
    if (role === 'student') {
      const summary = page.locator('.trk-lesson-summary');
      for (const selector of ['.trk-person-text b', '.trk-person-text span']) {
        await fits(summary.locator(selector), summary);
      }
      await fits(
        summary.getByRole('link', { name: 'Анкета', exact: true }),
        summary,
      );
      await fits(
        summary.getByRole('link', { name: /^(Открыть переписку|Написать)$/ }),
        summary,
      );
    }
    await expectNoHorizontalScroll(page);
  });

  test(`${role}: профиль и действия доступны из кабинета`, async ({ page }) => {
    await login(page, role);
    await page.goto(prefix + '/account');
    await expect(
      page.locator('.trk-profile-edit-identity'),
    ).toHaveAccessibleName(/Редактировать профиль .+@/);
    await visibleNames(page);
    if (role === 'student') {
      await page.getByRole('link', { name: 'История обучения' }).click();
      await expect(page).toHaveURL(/\/me\/history/);
    } else {
      await page.getByRole('link', { name: 'Ученики', exact: true }).click();
      const heading = page.getByRole('heading', {
        name: 'Ученики',
        exact: true,
      });
      await expect(heading).toBeVisible();
      const bottom = await heading.evaluate(
        (el) => el.getBoundingClientRect().bottom,
      );
      for (const name of ['Истории учеников', 'Материалы']) {
        const action = page.getByRole('link', { name, exact: true });
        await fits(action, page.locator('main'));
        const box = await action.boundingBox();
        expect(box?.y).toBeGreaterThanOrEqual(bottom + 8);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
    }
    await expectNoHorizontalScroll(page);
  });
}

test('регулярная запись и обращение: отзывы и длинная причина помещаются в карточку', async ({
  page,
}) => {
  await login(page, 'student');
  await page.goto('/book/ekaterina-morozova?kind=regular');
  const tutor = page.locator('.tutor-card--compact');
  await fits(tutor.locator('.tutor-card-review-label'), tutor);
  await fits(tutor.locator('.trh-card-reviews'), tutor);
  await page.goto('/me/lessons/l-7/problem');
  const card = page.locator('.trk-lesson-problem');
  const options = card.locator('.opt');
  await expect(options).toHaveCount(4);
  for (const reason of await options.all()) await fits(reason, card);
  const reason = page.getByRole('button', {
    name: 'Урок прошёл не так, как договаривались',
  });
  await reason.click();
  await expect(reason).toHaveAttribute('aria-pressed', 'true');
  await fits(reason, card);
  await expectNoHorizontalScroll(page);
});

test('администратор: фильтр скрытых анкет и метрики без горизонтальной прокрутки', async ({
  page,
}) => {
  await login(page, 'admin');
  await page.goto('/admin/profiles');
  await expect(page.locator('.trk-admin-row').first()).toBeVisible();
  await visibleNames(page);
  const select = page.getByRole('combobox', { name: 'Статус анкеты' });
  if (await select.isVisible()) {
    await select.selectOption('hidden');
    await expect(select).toHaveValue('hidden');
  } else {
    const tab = page.getByRole('tab', { name: 'Скрытые' });
    await fits(tab, page.locator('.trk-admin-tools-row'));
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  const menu = page.locator('.trk-admin-tools summary');
  await menu.click();
  await fits(page.getByRole('button', { name: 'Выйти' }), page.locator('main'));
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  if (await page.locator('.trk-tabbar').isVisible()) await menu.click();
  await page.getByRole('link', { name: 'Метрики' }).click();
  await expect(
    page.getByRole('heading', { name: 'Метрики', exact: true }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('Меню администратора: надпись помещается в кнопку, действия остаются на экране', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/disputes');
  const trigger = page.locator('.trk-admin-tools summary');
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : width === 390 ? 844 : 900 });
    await expect(trigger).toBeInViewport({ ratio: 1 });
    const fits = await trigger.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return text.left >= bounds.left && text.right <= bounds.right;
    });
    expect(fits).toBe(true);
    await trigger.press('Enter');
    const menu = page.locator('.trk-admin-tools .trh-drop-menu');
    await expect(menu.getByRole('button', { name: 'Выйти' })).toBeInViewport({ ratio: 1 });
    if (width < 761) await expect(menu.getByRole('link', { name: 'Метрики' })).toBeInViewport({ ratio: 1 });
    await trigger.press('Escape');
    await expect(menu).toBeHidden();
  }
});

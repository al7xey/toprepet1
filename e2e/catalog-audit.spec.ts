import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test('JSON-LD каталога соответствует карточкам после поиска и очистки', async ({ page }) => {
  await page.goto('/teachers');
  const assertSchema = async () => {
    await expect(page.getByRole('region', { name: 'Преподаватели', exact: true })).toHaveAttribute('aria-busy', 'false');
    await expect.poll(async () => page.evaluate(() => {
      const pages = [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((tag) => JSON.parse(tag.textContent || '{}')).filter((schema) => schema['@type'] === 'CollectionPage');
      const cards = [...document.querySelectorAll<HTMLAnchorElement>('a.tc')].map((card) => new URL(card.href).pathname);
      const schema = pages[0];
      return pages.length === 1 && JSON.stringify(schema.mainEntity?.itemListElement.map((entry: { item: { url: string } }) => new URL(entry.item.url).pathname) ?? []) === JSON.stringify(cards);
    })).toBe(true);
  };
  await assertSchema();
  await page.getByRole('searchbox').fill('Анна');
  await page.getByRole('searchbox').press('Enter');
  await expect(page.locator('a.tc').first()).toContainText('Анна');
  await assertSchema();
  await page.getByRole('searchbox').fill('несуществующий-преподаватель-123456789');
  await page.getByRole('searchbox').press('Enter');
  await expect(page.getByText('Репетиторы не найдены', { exact: true })).toBeVisible();
  await assertSchema();
  await page.getByRole('button', { name: 'Очистить поиск' }).click();
  await expect(page.locator('a.tc').first()).toBeVisible();
  await assertSchema();
});

test('пустой каталог предлагает создать заявку только ученику', async ({ page }) => {
  for (const role of ['student', 'tutor', 'admin'] as const) {
    await login(page, role);
    await page.goto('/teachers?query=несуществующий-преподаватель-123456789');
    await expect(page.getByText('Репетиторы не найдены', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Создать заявку', exact: true })).toHaveCount(role === 'student' ? 1 : 0);
    await logout(page);
  }
});

test('длинные данные анкеты не создают горизонтальную прокрутку', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'ширины задаются явно');
  await login(page, 'student');
  await page.goto('/teachers');
  await expect(page.locator('a.tc').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Преподаватели', exact: true })).toHaveAttribute('aria-busy', 'false');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const tutor = state.tutors.find((item: { id: string }) => item.id === 'ekaterina-morozova');
    tutor.name = 'А'.repeat(100);
    tutor.headline = 'Преподаватель' + 'Б'.repeat(150);
    tutor.subjects = ['Английский язык', 'История', 'Основы сравнительно-исторического языкознания', 'Информатика', 'Б'.repeat(55)];
    tutor.intro = 'В'.repeat(300);
    tutor.rating = 4.9;
    localStorage.setItem(key, JSON.stringify(state));
  });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/teachers/ekaterina-morozova');
    await expect(page.locator('h1')).toHaveText('А'.repeat(100));
    await expectNoHorizontalScroll(page);
    const bounds = await page.locator('.trh-pf-sheet, .trh-pf h1, .trh-pf-role, .trh-pf-intro').evaluateAll((elements) => elements.map((element) => {
      const box = element.getBoundingClientRect();
      return box.left >= -1 && box.right <= innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1;
    }));
    expect(bounds.every(Boolean), 'содержимое анкеты не должно обрезаться даже при overflow-x:hidden').toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`long-profile-${width}.png`), fullPage: true });
    await page.goto('/teachers');
    const card = page.locator('a.tc[href*="ekaterina-morozova"]');
    await expect(card).toContainText('А'.repeat(100));
    const name = card.locator('.trh-tutor-name');
    const description = card.locator('.tutor-card-description');
    await expect(description).toHaveText(/^ПреподавательБ+…$/);
    expect(Array.from(await description.innerText())).toHaveLength(120);
    await expect(card.locator('.trh-card-reviews .rt')).toHaveText('4,9');
    await expect(name).toHaveAttribute('title', 'А'.repeat(100));
    await expect(card.locator('.tutor-card-subject-tag')).toHaveText(['Английский язык', 'История', 'Основы сравнительно-исторического языкознания']);
    await expect(card.locator('.tutor-card-subject-overflow')).toHaveCount(0);
    await expect(card.locator('.tutor-card-subject')).toHaveAttribute('title', /Информатика/);
    // Анонс ограничен по символам, а не по высоте. Имя и анонс должны переноситься без обрезания.
    const layout = await card.evaluate((element) => {
      const name = element.querySelector<HTMLElement>('.trh-tutor-name')!;
      const subject = element.querySelector<HTMLElement>('.tutor-card-subject')!;
      const price = element.querySelector<HTMLElement>('.trh-price')!;
      const reviews = element.querySelector<HTMLElement>('.trh-card-reviews')!;
      const description = element.querySelector<HTMLElement>('.tutor-card-description')!;
      const nameBox = name.getBoundingClientRect();
      const descriptionBox = description.getBoundingClientRect();
      const reviewsBox = reviews.getBoundingClientRect();
      const priceBox = price.getBoundingClientRect();
      const cardBox = element.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(name);
      const textFits = (node: HTMLElement) => {
        const bounds = node.getBoundingClientRect();
        range.selectNodeContents(node);
        return node.scrollWidth <= node.clientWidth + 1 &&
          node.scrollHeight <= node.clientHeight + 1 &&
          [...range.getClientRects()].every((rect) =>
            rect.left >= bounds.left - 2 && rect.right <= bounds.right + 2 &&
            rect.top >= bounds.top - 2 && rect.bottom <= bounds.bottom + 2);
      };
      const apart = (a: DOMRect, b: DOMRect) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
      return {
        nameWraps: range.getClientRects().length > 1,
        nameFits: nameBox.right <= cardBox.right && textFits(name),
        descriptionFits: textFits(description) && apart(descriptionBox, reviewsBox) && apart(descriptionBox, priceBox),
        subjectsFit: subject.scrollWidth <= subject.clientWidth + 1,
        reviewsFit: reviewsBox.left >= cardBox.left && reviewsBox.right <= cardBox.right + 1 && reviewsBox.bottom <= cardBox.bottom && apart(nameBox, reviewsBox),
        priceFits: priceBox.right <= cardBox.right && priceBox.bottom <= cardBox.bottom,
      };
    });
    expect(layout, `содержимое карточки на ширине ${width}px`).toEqual({ nameWraps: true, nameFits: true, descriptionFits: true, subjectsFit: true, reviewsFit: true, priceFits: true });
    await expectNoHorizontalScroll(page);
  }
});

test('палитра стеклянной карточки не зависит от фотографии и сохраняется при её ошибке', async ({ page }) => {
  await page.goto('/teachers');
  const card = page.locator('.tutor-card').first();
  const photo = card.locator('img');

  await expect(page.getByRole('searchbox')).toBeEnabled();
  const setPhoto = async (background: string) => {
    await photo.evaluate(async (img: HTMLImageElement, color) => {
      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 160;
      const paint = canvas.getContext('2d')!;
      paint.fillStyle = color;
      paint.fillRect(0, 0, canvas.width, canvas.height);
      img.removeAttribute('srcset');
      img.src = canvas.toDataURL();
      await img.decode();
    }, background);
  };
  const subject = card.locator('.tutor-card-subject');

  const surface = await card.evaluate(el => {
    const css = getComputedStyle(el);
    return { color: css.backgroundColor, image: css.backgroundImage };
  });
  const ink = await subject.evaluate(el => getComputedStyle(el).color);
  expect(surface.image).toMatch(/gradient\(/);
  // All foreground channels remain dark against the light material.
  expect(Math.max(...ink.match(/[\d.]+/g)!.slice(0, 3).map(Number))).toBeLessThan(95);
  const checkPalette = async () => {
    await expect(card).toHaveCSS('background-color', surface.color);
    await expect(card).toHaveCSS('background-image', surface.image);
    await expect(subject).toHaveCSS('color', ink);
  };
  await setPhoto('#266ce0');
  await checkPalette();
  await setPhoto('#fff');
  await checkPalette();
  await photo.evaluate((img: HTMLImageElement) => { img.src = 'data:image/png;base64,invalid'; });
  await expect(photo).toHaveCount(0);
  await expect(card.locator('.tutor-card-photo .i')).toBeVisible();
  await checkPalette();
});

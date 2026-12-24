import { expect, type Locator } from '@playwright/test';

/** Probe the rendered position *without* scrolling the element or activating it.
 * DOMRect / elementFromPoint can disagree under root CSS zoom in WebKit. */
export async function expectPointerHit(
  target: Locator,
  points: 'centre' | 'vertical-edges' = 'centre',
) {
  const box = await target.boundingBox();
  expect(box, 'Target has a rendered box').not.toBeNull();
  const { x, y, width, height } = box!;
  expect(width).toBeGreaterThan(0);
  expect(height).toBeGreaterThan(points === 'vertical-edges' ? 6 : 0);
  const page = target.page();
  for (const py of points === 'centre'
    ? [y + height / 2]
    : [y + 3, y + height - 3]) {
    const px = x + width / 2;
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    expect(px).toBeGreaterThanOrEqual(0);
    expect(px).toBeLessThan(viewport!.width);
    expect(py).toBeGreaterThanOrEqual(0);
    expect(py).toBeLessThan(viewport!.height);
    const probe = await target.evaluateHandle((element) => {
      const result = { hit: false };
      const observe = (e: MouseEvent) => {
        result.hit = e.target instanceof Node && element.contains(e.target);
      };
      document.addEventListener('mousemove', observe, true);
      return {
        result,
        stop: () => document.removeEventListener('mousemove', observe, true),
      };
    });
    try {
      await page.mouse.move(px, py);
      await expect
        .poll(() => probe.evaluate((p) => p.result.hit), {
          message: 'A real pointer must land on the target, not on an overlay',
        })
        .toBe(true);
    } finally {
      await probe.evaluate((p) => p.stop());
      await probe.dispose();
    }
  }
}

/** Compare in the engine's own rounded pixels, at the same effective zoom.
 * The reference is hidden and cannot scroll, intercept input or change focus. */
export async function expectQueueFocusRing(row: Locator) {
  const ring = await row.evaluate((element) => {
    const ref = document.createElement('span');
    ref.style.cssText =
      'position:absolute;visibility:hidden;pointer-events:none;outline:2px solid var(--focus-ring);outline-offset:-3px';
    element.appendChild(ref);
    try {
      const shape = (node: Element) => {
        const s = getComputedStyle(node);
        return [
          s.outlineStyle,
          s.outlineWidth,
          s.outlineColor,
          s.outlineOffset,
        ];
      };
      return {
        actual: shape(element),
        expected: shape(ref),
        focusVisible: element.matches(':focus-visible'),
      };
    } finally {
      ref.remove();
    }
  });
  expect(ring.focusVisible).toBe(true);
  expect(ring.actual).toEqual(ring.expected);
}

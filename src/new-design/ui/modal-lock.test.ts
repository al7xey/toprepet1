import { describe, expect, it } from 'vitest';
import { createModalLock } from './modal-lock';

describe('portaled dialog page lock', () => {
  function fixture() {
    const page = { inert: false };
    const permanentlyInactive = { inert: true };
    const first = { inert: false };
    const second = { inert: false };
    let children = [page, permanentlyInactive, first];
    const style = { overflow: 'auto' };
    const lock = createModalLock(() => children, style);
    const closeFirst = lock(first);
    expect(page.inert).toBe(true);
    expect(first.inert).toBe(false);
    children = [...children, second];
    const closeSecond = lock(second);
    expect(first.inert).toBe(true);
    expect(second.inert).toBe(false);
    return { page, first, second, permanentlyInactive, closeFirst, closeSecond, style };
  }

  it('unlocks the page even when the older dialog is removed first', () => {
    const { page, second, permanentlyInactive, closeFirst, closeSecond, style } = fixture();
    closeFirst();
    expect(page.inert).toBe(true);
    expect(second.inert).toBe(false);
    expect(style.overflow).toBe('hidden');
    closeSecond();
    expect(page.inert).toBe(false);
    expect(permanentlyInactive.inert).toBe(true);
    expect(style.overflow).toBe('auto');
  });

  it('returns interaction to the underneath dialog on normal close', () => {
    const { page, first, closeFirst, closeSecond, style } = fixture();
    closeSecond();
    expect(first.inert).toBe(false);
    expect(page.inert).toBe(true);
    expect(style.overflow).toBe('hidden');
    closeFirst();
    expect(page.inert).toBe(false);
    expect(style.overflow).toBe('auto');
  });
});

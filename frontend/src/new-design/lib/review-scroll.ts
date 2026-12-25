/** A review may mount before the tutor's other public sections finish loading.
 * Preserve the requested target across those layout shifts, until the reader
 * starts navigating or scrolling. Ordinary page anchors keep their behavior. */
export function revealReviewAnchor(section: HTMLElement) {
  let frame = 0;
  let stopped = false;
  let quietTimer = 0;
  let hardTimer = 0;
  const profile = section.closest('.trh-pf-main');
  const controller = new AbortController();
  const header = document.querySelector('.trh-public-nav');
  const dock = document.querySelector('.trk-tabbar');
  const correct = () => {
    frame = 0;
    if (stopped || !section.isConnected) return;
    const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0) + 16;
    const dockBox = dock?.getBoundingClientRect();
    const bottom = dockBox?.height ? Math.min(window.innerHeight, dockBox.top) - 8 : window.innerHeight;
    const box = section.getBoundingClientRect();
    // If the whole target fits, keep its last line above the dock. For a
    // longer review, reveal its beginning; the reader may scroll normally.
    const overflow = box.height <= bottom - top && box.bottom > bottom ? box.bottom - bottom : 0;
    if (overflow || box.top < top || box.top > bottom) {
      window.scrollBy({ top: overflow || box.top - top, behavior: 'instant' });
    }
  };
  const pendingLayout = () => profile?.hasAttribute('data-review-layout-pending') ||
    profile?.querySelector('[data-review-layout-pending]');
  const schedule = () => {
    if (stopped) return;
    window.clearTimeout(quietTimer);
    if (!frame) frame = requestAnimationFrame(correct);
    // Let explicitly pending public requests settle, then observe only a short
    // quiet period. A hard timeout prevents pinned scrolling on a stalled API.
    if (!pendingLayout()) quietTimer = window.setTimeout(stop, 500);
  };
  const observer = new ResizeObserver(schedule);
  const mutations = new MutationObserver(schedule);
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    window.clearTimeout(quietTimer);
    window.clearTimeout(hardTimer);
    observer.disconnect();
    mutations.disconnect();
    controller.abort();
  };
  for (const element of new Set([section, profile, header, dock])) {
    if (element) observer.observe(element);
  }
  if (profile) mutations.observe(profile, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-review-layout-pending'] });
  hardTimer = window.setTimeout(stop, 10_000);
  // Do not steal the scroll position back after the user takes control.
  for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown']) {
    window.addEventListener(event, stop, { capture: true, passive: true, signal: controller.signal });
  }
  section.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
  schedule();
  return stop;
}

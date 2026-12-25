import { useEffect, useRef, type RefObject } from 'react';

// The optical field is static in surface coordinates. Only its backdrop moves.
function displacement(width: number, height: number, radius: number) {
  const scale = Math.min(1, 960 / width, 640 / height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const pixels = ctx.createImageData(canvas.width, canvas.height);
  const bevel = Math.min(16, radius * .62);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const px = (x + .5) / scale - width / 2;
      const py = (y + .5) / scale - height / 2;
      const dx = Math.sign(px) * Math.max(0, Math.abs(px) - width / 2 + radius);
      const dy = Math.sign(py) * Math.max(0, Math.abs(py) - height / 2 + radius);
      const distance = Math.hypot(dx, dy);
      const depth = Math.max(0, Math.min(1, (radius - distance) / bevel));
      const bend = 123 * (1 - depth) ** 2 / Math.max(distance, 1);
      const offset = (y * canvas.width + x) * 4;
      pixels.data[offset] = 128 - dx * bend;
      pixels.data[offset + 1] = 128 - dy * bend;
      pixels.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

/** Static refraction map for the moving surface only; never filter its labels. */
export function DesktopLens({ id, target, elementRef, compact = false }: { id: string; target?: string; elementRef?: RefObject<HTMLElement | null>; compact?: boolean | 'adaptive' }) {
  const map = useRef<SVGFEImageElement>(null);
  useEffect(() => {
    const element = elementRef?.current ?? (target ? document.querySelector<HTMLElement>(target) : null);
    const image = map.current;
    if (!element || !image || !window.ResizeObserver) return;
    const breakpoint = compact === 'adaptive' ? '' : compact ? '(min-width: 961px), ' : '(max-width: 960px), ';
    const disabled = matchMedia(`${breakpoint}(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)`);
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        element.style.removeProperty('--refraction');
        if (disabled.matches || !element.offsetWidth || !element.offsetHeight) return;
        const { offsetWidth: w, offsetHeight: h } = element;
        const url = displacement(w, h, Math.min(w / 2, h / 2, parseFloat(getComputedStyle(element).borderTopLeftRadius)));
        if (!url) return;
        image.setAttribute('href', url);
        element.style.setProperty('--refraction', 'url(#' + id + ')');
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    disabled.addEventListener('change', update);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      disabled.removeEventListener('change', update);
      element.style.removeProperty('--refraction');
    };
  }, [target, id, elementRef, compact]);
  return <svg aria-hidden="true" width="0" height="0" style={{position:'absolute',pointerEvents:'none'}}>
    <defs>
      <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feImage ref={map} width="100%" height="100%" preserveAspectRatio="none" result="field" />
        <feDisplacementMap in="SourceGraphic" in2="field" scale={compact ? 17 : 42} xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>;
}


export const movingLens = {
  onPointerOver(event: React.PointerEvent<HTMLElement>) {
    const link = (event.target as Element).closest('a');
    if (!link || event.pointerType === 'touch') return;
    const style = event.currentTarget.style;
    style.setProperty('--lens-left', link.offsetLeft + 'px');
    style.setProperty('--lens-top', link.offsetTop + 'px');
    style.setProperty('--lens-width', link.offsetWidth + 'px');
    style.setProperty('--lens-height', link.offsetHeight + 'px');
  },
};

/** Convert viewport geometry into layout pixels when the desktop UI is enlarged. */
export function documentScale(): number {
  return Number.parseFloat(window.getComputedStyle(document.documentElement).zoom) || 1;
}

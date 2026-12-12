/**
 * Куда вернуть пользователя после входа. Допускаем только внутренние адреса сайта:
 * иначе параметр ?next= можно использовать для перенаправления на чужой сайт.
 */
export function safeNext(value: string | null | undefined, fallback: string): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  try {
    const url = new URL(value, 'https://toprepet.invalid');
    if (url.origin !== 'https://toprepet.invalid') return fallback;
    // The browser normalizes dot segments; the router also decodes route paths and matches case-insensitively.
    const decodedPath = decodeURIComponent(url.pathname);
    if (decodedPath.startsWith('//') || decodedPath.startsWith('/\\') ||
        /^\/(?:login|signup|reset-password|verify-email|auth\/verify)(?:\/|$)/i.test(decodedPath)) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

/** Local and deployed cross-origin API photos use the existing CORS allowlist.
 * Do not change credential mode for same-origin, demo, external or private files. */
export function publicAvatarCors(photo: string, apiBase: string | undefined, pageOrigin?: string): 'anonymous' | undefined {
  if (!apiBase) return;
  try {
    const source = new URL(photo);
    const api = new URL(apiBase);
    if (source.origin !== api.origin || source.origin === pageOrigin) return;
    if (/^\/media\/photos\/[A-Za-z0-9._-]+$/u.test(source.pathname)) return 'anonymous';
  } catch { /* Relative URLs, data URIs and non-URL references retain the existing behavior. */ }
}

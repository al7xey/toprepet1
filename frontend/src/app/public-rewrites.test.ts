import { describe, expect, it } from 'vitest';
import config from '../../../vercel.json';

// These Vercel sources intentionally use literal paths and regular-expression groups,
// so their pathname coverage can be checked without deploying or signing in to Vercel.
const rewrite = (url: string) => {
  const { pathname } = new URL(url, 'https://toprepet.ru');
  // Absolute destinations are ingress proxies, not SPA shell rewrites.
  return config.rewrites.find(({ source, destination }) =>
    destination === '/index.html' && new RegExp(`^${source}$`).test(pathname)
  )?.destination;
};

describe('Vercel public SPA fallback', () => {
  it.each([
    '/learn', '/learn/', '/learn?subject=math',
    '/learn/math/equation', '/learn/english/present-simple/',
    '/learn/english/present_simple',
    '/assistant', '/assistant/', '/ready', '/ready/',
    '/teachers/t-test1', '/teachers/t-test1/?subject=math',
  ])('opens %s directly without losing its URL', (url) => {
    expect(rewrite(url)).toBe('/index.html');
  });

  it.each([
    '/assets/app.js', '/images/learning-journey.svg', '/robots.txt', '/sitemap.xml',
    '/learn.html', '/learn/math', '/learn/math/data.json', '/learn/math/equation/extra',
    '/assistant/status', '/assistant.js', '/learning',
    '/teachers', '/teachers/data.json', '/teachers/t-test1/extra',
  ])('leaves %s to normal file or 404 handling', (url) => {
    expect(rewrite(url)).toBeUndefined();
  });
});

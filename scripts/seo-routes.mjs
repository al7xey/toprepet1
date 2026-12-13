import pages from '../frontend/src/shared/config/seo-pages.json' with { type: 'json' };

// Use the compiled Vite mode, not the environment of the separate Node script.
import { httpMode } from '../dist-server/entry-server.js';
export const routes = Object.keys(pages).filter(path => !httpMode || !path.startsWith('/teachers/'));
export const titles = Object.fromEntries(Object.entries(pages).map(([path, page]) => [path, page.title]));
export const descriptions = Object.fromEntries(Object.entries(pages).map(([path, page]) => [path, page.description]));
export const canonicalForRoute = route => route === '/' ? 'https://toprepet.ru/' : `https://toprepet.ru${route}/`;

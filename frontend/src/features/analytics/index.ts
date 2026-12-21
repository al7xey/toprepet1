import {
  subjects,
  foundationSubjects,
  goals,
  exams,
} from '../../entities/lesson';
import { teachers } from '../../entities/teacher';
import { cookieChoice, clearAnalyticsCookies } from '../../shared/lib/cookie-consent';

export const METRIKA_ID = 112922088;
export type AnalyticsGoal =
  | 'contact_student_click'
  | 'contact_tutor_click'
  | 'contact_telegram'
  | 'contact_whatsapp'
  | 'contact_vk'
  | 'contact_max'
  | 'lesson_picker_view'
  | 'lesson_selection'
  | 'lesson_contact_step'
  | 'teachers_catalog_view'
  | 'teacher_profile_view'
  | 'teacher_search'
  | 'teacher_filter'
  | 'faq_open'
  | 'section_view'
  | 'scroll_75'
  | 'engaged_60'
  | 'blog_article_view'
  | 'blog_cta_click'
  | 'book_start';
type Params = Record<string, string | number | boolean>;
type MetrikaWindow = Window & {
  ym?: ((id: number, method: string, ...args: unknown[]) => void) & {
    a?: unknown[][];
    l?: number;
  };
};
let active = false;
let previousUrl: string | undefined;

export function analyticsEnabled() {
  return cookieChoice() === 'all';
}

function isPrivateAnalyticsPath(pathname: string) {
  try {
    const path = decodeURIComponent(pathname);
    return /^\/blog\/admin(?:\/|$)/i.test(path) ||
      /^\/(?:me|tutor|admin|book|onboarding|auth|login|signup|reset-password|verify-email)(?:\/|$)/i.test(path);
  } catch {
    return true;
  }
}

export function isPublicAnalyticsPage(hostname: string, pathname: string) {
  return ['toprepet.ru', 'www.toprepet.ru'].includes(hostname) && !isPrivateAnalyticsPath(pathname);
}

function safeReferrer(href: string) {
  if (!href) return '';
  try {
    const source = new URL(href);
    if (!['http:', 'https:'].includes(source.protocol)) return '';
    // A previous auth URL may contain a one-time code or email; never attribute it.
    if (['toprepet.ru', 'www.toprepet.ru'].includes(source.hostname) && isPrivateAnalyticsPath(source.pathname)) return '';
    return analyticsUrl(href);
  } catch {
    return '';
  }
}

export function pageKind(pathname: string) {
  if (pathname === '/') return 'home';
  if (/^\/teachers\/.+/.test(pathname)) return 'teacher_profile';
  if (/^\/teachers\/?$/.test(pathname)) return 'teachers';
  if (/^\/lessons\/?$/.test(pathname)) return 'lessons';
  if (/^\/for-repetitor\/?$/.test(pathname)) return 'for_tutors';
  if (pathname.startsWith('/blog/articles/')) return 'blog_article';
  if (/^\/blog(?:\/|$)/.test(pathname)) return 'blog';
  if (/^\/free-intro\/?$/.test(pathname)) return 'free_intro';
  if (/^\/contact\/?$/.test(pathname)) return 'contact';
  if (/^\/(?:login|signup|reset-password|verify-email)\/?$/.test(pathname)) return 'auth';
  if (/^\/requests\/?$/.test(pathname)) return 'requests';
  if (/^\/help\/?$/.test(pathname)) return 'help';
  if (/^\/legal(?:\/|$)/.test(pathname)) return 'legal';
  return 'other';
}

// Only catalog values are sent. Search text, messages and arbitrary input stay on the site.
export function safeChoice(value: string) {
  return [
    ...subjects,
    ...foundationSubjects,
    ...exams,
    ...goals.map((item) => item.id),
    ...goals.map((item) => item.label),
    'До школы',
    ...Array.from({ length: 11 }, (_, i) => String(i + 1)),
  ].includes(value)
    ? value
    : 'other';
}

export function analyticsUrl(href: string) {
  const source = new URL(href);
  const clean = new URL(source.pathname, source.origin);
  // Keep attribution; strip arbitrary search, message, email and admin parameters.
  for (const key of [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'yclid',
    'gclid',
  ]) {
    const value = source.searchParams.get(key);
    if (
      value &&
      /^[\p{L}\p{N}_. -]{1,120}$/u.test(value) &&
      (key === 'yclid' || key === 'gclid' || !/\d{7,}/.test(value))
    )
      clean.searchParams.set(key, value);
  }
  return clean.href;
}

export function syncAnalytics() {
  const target = window as MetrikaWindow;
  if (!analyticsEnabled() || !isPublicAnalyticsPage(location.hostname, location.pathname)) {
    if (active) target.ym?.(METRIKA_ID, 'destruct');
    // If consent was withdrawn while the vendor script was downloading,
    // discard its queued init/events so they cannot run after withdrawal.
    if (target.ym?.a) {
      target.ym.a.length = 0;
      document.querySelector('script[data-toprepet-analytics]')?.remove();
      delete target.ym;
    }
    active = false;
    previousUrl = undefined;
    if (!analyticsEnabled()) clearAnalyticsCookies();
    return false;
  }
  if (!target.ym) {
    const queue = Object.assign(
      (...args: unknown[]) => {
        queue.a.push(args);
      },
      { a: [] as unknown[][], l: Date.now() },
    );
    target.ym = queue;
    const script = document.createElement('script');
    script.async = true;
    script.dataset.toprepetAnalytics = '';
    script.src = `https://mc.yandex.ru/metrika/tag.js?id=${METRIKA_ID}`;
    document.head.append(script);
  }
  if (!active) {
    target.ym(METRIKA_ID, 'init', {
      defer: true,
      webvisor: false,
      clickmap: false,
      trackLinks: false,
      accurateTrackBounce: true,
      trackHash: false,
      publisher: 'schema.org',
      url: analyticsUrl(location.href),
      referrer: safeReferrer(document.referrer),
    });
    active = true;
  }
  return true;
}

export function trackGoal(goal: AnalyticsGoal, params: Params = {}) {
  if (!active || !analyticsEnabled() || !isPublicAnalyticsPage(location.hostname, location.pathname))
    return;
  (window as MetrikaWindow).ym?.(METRIKA_ID, 'reachGoal', goal, {
    page: pageKind(location.pathname),
    ...params,
  });
}

/** A public profile view is counted only after its API data is confirmed. */
export function confirmedProfileView<T extends { status: string }>(
  profile: T | undefined, request: { loading: boolean; error: string | null; status?: number },
): T | null {
  return profile?.status === 'published' && !request.loading && !request.error && request.status !== 404 ? profile : null;
}

export function trackProfileViewOnce<T>(profile: T | null, viewed: { current: T | null }) {
  if (!profile || viewed.current === profile) return;
  viewed.current = profile;
  trackGoal('teacher_profile_view');
}

export function trackPage() {
  if (!syncAnalytics()) return;
  const url = analyticsUrl(location.href);
  if (url === previousUrl) return;
  (window as MetrikaWindow).ym?.(METRIKA_ID, 'hit', url, {
    referer:
      previousUrl ?? (safeReferrer(document.referrer)),
    title: document.title,
    params: { page: pageKind(location.pathname) },
  });
  previousUrl = url;
  const kind = pageKind(location.pathname);
  if (kind === 'lessons') trackGoal('lesson_picker_view');
  if (kind === 'teachers') trackGoal('teachers_catalog_view');
  if (kind === 'blog_article') trackGoal('blog_article_view');
}

export function trackMessenger(
  messenger: 'telegram' | 'whatsapp' | 'vk' | 'max',
) {
  const teacher = teachers.find(
    (item) => location.pathname.replace(/\/$/, '') === `/teachers/${item.id}`,
  );
  const params = { messenger, ...(teacher ? { teacher: teacher.id } : {}) };
  trackGoal(
    location.pathname.startsWith('/for-repetitor')
      ? 'contact_tutor_click'
      : 'contact_student_click',
    params,
  );
  trackGoal(`contact_${messenger}`, params);
}

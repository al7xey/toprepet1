import {
  subjects,
  foundationSubjects,
  goals,
  exams,
} from '../../entities/lesson';
import seoPages from '../../shared/config/seo-pages.json';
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

const knownPages: Record<string,{title:string}> = seoPages;
const publicPaths: Record<string,string> = {'/blog':'Блог TopRepet','/contact':'Контакты','/lessons':'Репетиторы','/free-intro':'Знакомство','/ready':'Репетиторы','/learn':'Практика'};
function publicRoute(pathname:string):{path:string;title:string}|null {
  const path=pathname.replace(/\/$/,'')||'/';
  if(Object.prototype.hasOwnProperty.call(knownPages,path))return {path,title:knownPages[path].title};
  if(Object.prototype.hasOwnProperty.call(publicPaths,path))return {path,title:publicPaths[path]};
  // Never include the actual identifier, child data or user-authored slugs in external telemetry.
  if(/^\/teachers\/[^/]+$/.test(path))return {path:'/teachers/profile',title:'Анкета репетитора'};
  if(/^\/blog\/articles\/[^/]+$/.test(path))return {path:'/blog/articles/article',title:'Статья'};
  if(/^\/blog\/rubrics\/[^/]+$/.test(path))return {path:'/blog/rubrics/rubric',title:'Рубрика'};
  return null;
}

export function isPublicAnalyticsPage(hostname: string, pathname: string) {
  return ['toprepet.ru', 'www.toprepet.ru'].includes(hostname) && publicRoute(pathname)!==null;
}

function safeReferrer(href: string) {
  if (!href) return '';
  try {
    const source=new URL(href);
    if(isPublicAnalyticsPage(source.hostname,source.pathname))return analyticsUrl(source.href);
    if(source.protocol==='https:' && ['yandex.ru','www.google.com','google.com','vk.com','t.me'].includes(source.hostname))return source.origin+'/';
    return '';
  } catch { return ''; }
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
  const route=publicRoute(source.pathname);
  const clean=new URL(route?.path==='/'?'/':(route?.path??'/unknown')+'/',source.origin);
  const channel=source.searchParams.get('utm_source');
  if(channel && ['yandex','google','vk','telegram','community','recommend'].includes(channel))clean.searchParams.set('utm_source',channel);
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
    script.referrerPolicy = 'no-referrer';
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
      url: analyticsUrl(location.href),
      referrer: safeReferrer(document.referrer),
    });
    active = true;
  }
  return true;
}

function safeGoalParams(goal:AnalyticsGoal,p:Params):Params {
  if(goal==='book_start' && (p.kind==='regular'||p.kind==='intro'))return {kind:p.kind};
  if(goal==='teacher_search')return {has_query:p.has_query===true};
  if(goal==='teacher_filter' && typeof p.subject==='string')return {subject:['multiple','all'].includes(p.subject)?p.subject:safeChoice(p.subject)};
  if(goal==='faq_open'&&typeof p.question==='number'&&Number.isInteger(p.question)&&p.question>0&&p.question<=100)return {question:p.question};
  if(goal==='section_view'&&typeof p.section==='string'&&['teachers','intro','faq','how','subjects','reviews'].includes(p.section))return {section:p.section};
  if(goal.startsWith('contact_') && typeof p.messenger==='string' && ['telegram','whatsapp','vk','max'].includes(p.messenger))return {messenger:p.messenger};
  return {};
}

export function trackGoal(goal: AnalyticsGoal, params: Params = {}) {
  if (!active || !analyticsEnabled() || !isPublicAnalyticsPage(location.hostname, location.pathname))
    return;
  (window as MetrikaWindow).ym?.(METRIKA_ID, 'reachGoal', goal, {
    page: pageKind(location.pathname),
    ...safeGoalParams(goal,params),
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
    title: publicRoute(location.pathname)?.title ?? 'TopRepet',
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
  const params = { messenger };
  trackGoal(
    location.pathname.startsWith('/for-repetitor')
      ? 'contact_tutor_click'
      : 'contact_student_click',
    params,
  );
  trackGoal(`contact_${messenger}`, params);
}

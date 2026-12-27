import type { Role, User } from '../api/types';
import type { PageLayoutOptions, RouteShellKind } from './route-shell-context';

export interface RouteShellPolicy extends PageLayoutOptions { kind: RouteShellKind; role?: Role }

/** Match only real workspace routes. The session gate must render outside a
 * private frame until identity and role are verified, including on refresh.
 * Public pages that already enter the cabinet for a signed-in user share
 * the same frame when navigating from a dock destination. */
export function routeShellPolicy(pathname: string, session: { user: Pick<User,'id'|'role'> | null; checking: boolean; error: string | null }): RouteShellPolicy | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const user = !session.checking && !session.error ? session.user : null;
  // The first-message route has two distinct entry modes. A guest writes in
  // the public shell; a verified student opens/resumes inside their existing
  // cabinet. Never nest a cabinet main inside a public main while resolving
  // the recipient or checking the session.
  if (path === '/me/chats/new') {
    if (session.checking || session.error) return null;
    if (!user) return {kind:'public',narrow:true};
    return user.role === 'student' ? {kind:'cabinet',role:'student',narrow:true} : null;
  }
  const student = /^\/me\/(?:practice|history|favorites|tutors|lessons|account|notifications|chats|assistant|requests|payments)$/.test(path) ||
    /^\/me\/(?:lessons\/[^/]+(?:\/(?:review|problem))?|disputes\/[^/]+|account\/settings|chats\/(?!new$)[^/]+|requests\/[^/]+)$/.test(path) ||
    /^\/book\/[^/]+(?:\/done)?$/.test(path);
  const tutor = /^\/tutor\/(?:documents|lessons|schedule|finance|history|pro-materials|materials|students|account|requests|chats|reviews|notifications|profile)$/.test(path) ||
    /^\/tutor\/(?:lessons\/[^/]+|account\/settings|requests\/[^/]+|chats\/[^/]+|disputes\/[^/]+|profile\/(?:edit|stats))$/.test(path);
  const admin = /^\/admin(?:\/(?:chat-reports|documents|disputes|cancellations|reviews|subscriptions|metrics|profiles))?$/.test(path);
  const access = /^\/(?:account\/subscription|checkout(?:\/[^/]+)?)$/.test(path);
  const cabinetPublic = /^\/(?:teachers(?:\/[^/]+)?|help|learn(?:\/[^/]+\/[^/]+)?|requests)$/.test(path);
  if (path === '/me/requests/new' && !session.user && !session.checking && !session.error)
    return { kind:'public' };
  const sharedProtected = path === '/requests' || access;
  if (student || tutor || admin || sharedProtected) {
    if (!user || (student && user.role !== 'student') || (tutor && user.role !== 'tutor') || (admin && user.role !== 'admin') || (sharedProtected && user.role === 'admin')) return null;
    return cabinetPolicy(path, user.role);
  }
  if (cabinetPublic && user && user.role !== 'admin') return cabinetPolicy(path,user.role);
  if (path === '/onboarding' && user?.role !== 'student') return null;
  // Redirect aliases can briefly load, but must not introduce a second main.
  const auth = /^\/(?:login|signup|reset-password|verify-email|auth\/verify|onboarding)$/.test(path);
  const publicPage = path === '/' || cabinetPublic || auth ||
    /^\/(?:pricing|for-repetitor|ready|assistant|blog(?:\/rubrics(?:\/.*)?|\/articles\/[^/]+)?|legal(?:\/[^/]+)?)$/.test(path);
  if (!publicPage) return null;
  return { kind:'public', tight: path !== '/', narrow: auth,
    hideSignIn: auth };
}

function cabinetPolicy(path: string, role: Role): RouteShellPolicy {
  const thread = /^\/(?:me|tutor)\/chats\/[^/]+$/.test(path);
  const list = /^\/(?:me|tutor)\/chats$/.test(path);
  const narrow = /^\/(?:me\/practice|me\/account\/settings|tutor\/account\/settings|me\/lessons\/[^/]+(?:\/(?:review|problem))?|tutor\/lessons\/[^/]+|(?:me|tutor)\/disputes\/[^/]+|book\/[^/]+\/done|tutor\/profile\/edit|tutor\/reviews|tutor\/pro-materials|admin\/subscriptions|account\/subscription|checkout(?:\/[^/]+)?)$/.test(path);
  return { kind:'cabinet',role,narrow,chat:thread?'thread':list?'list':undefined };
}

import { api } from '../../api';
import { homeFor } from '../../api/session';
import type { User } from '../../api/types';
import { bookingAuthContinuation, resumeBookingState } from '../../lib/catalog-return';
import { safeNext } from '../../lib/safeNext';

/** The server decides whether the normal sign-in/sign-up flow needs the code screen. */
export const needsEmailVerification = (user: Pick<User, 'emailVerified'>) =>
  api.mode === 'http' && user.emailVerified === false;

export function authPath(
  path: '/login' | '/signup' | '/verify-email' | '/onboarding' | '/reset-password',
  next?: string | null,
) {
  const destination = safeNext(next, '');
  return destination ? path + '?next=' + encodeURIComponent(destination) : path;
}

/** Restore only the matching booking breadcrumb; neither the reset endpoint nor
 * the email needs the destination or navigation state. */
export function recoveryLinks(next: string | null, state: unknown) {
  const destination = safeNext(next, '');
  const booking = destination && resumeBookingState(state, destination);
  const url = new URL(destination || '/', 'https://toprepet.invalid');
  return {
    login: authPath('/login', destination),
    reset: authPath('/reset-password', destination),
    state: booking ? bookingAuthContinuation(url.pathname, url.search, booking) : undefined,
  };
}

// The caller passes an address already accepted by safeNext, or an empty string.
const routeOf = (next: string) =>
  decodeURIComponent(next.split(/[?#]/, 1)[0])
    .toLowerCase()
    .replace(/\/+$/, '');

/** Preserve the usual sign-up onboarding (independently of optional email verification). */
export function afterSignup(
  user: Pick<User, 'role' | 'onboarded'>,
  next?: string | null,
) {
  if (!user.onboarded && user.role === 'tutor') return '/tutor/profile/edit';
  const destination = safeNext(next, '');
  if (!user.onboarded && user.role === 'student') {
    const route = routeOf(destination);
    return authPath(
      '/onboarding',
      route === '/onboarding' || route.startsWith('/onboarding/')
        ? null
        : destination,
    );
  }
  return destination || homeFor(user.role);
}

/** Keep the same profile wizard while letting its back button return to a valid origin. */
export function afterEmailCheck(
  user: Pick<User, 'role' | 'onboarded'>,
  next?: string | null,
) {
  const from = safeNext(next, '');
  const to = afterSignup(user, from);
  const state =
    user.role === 'tutor' && !user.onboarded && from && routeOf(from) !== to
      ? { from }
      : undefined;
  return { to, state };
}

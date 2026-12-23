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

export function afterSignup(user: Pick<User, 'role' | 'onboarded'>, next?: string | null) {
  return safeNext(next, homeFor(user.role));
}

export function afterEmailCheck(user: Pick<User, 'role' | 'onboarded'>, next?: string | null) {
  return { to: afterSignup(user, next), state: undefined };
}

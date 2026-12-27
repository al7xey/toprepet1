import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

/** Role-prefixed notification links keep each workspace's notices separate.
 * Only their explicit subscription entry redirects; normal profile and placement
 * routes keep rendering as before, and the original role guard stays outside. */
export function SubscriptionNoticeEntry({ product, children }: { product: 'plus' | 'pro'; children: ReactNode }) {
  const location = useLocation();
  const notificationPath = product === 'pro' ? '/tutor/notifications' : '/me/notifications';
  if (new URLSearchParams(location.search).get('section') !== 'subscription') return children;
  const from = (location.state as { from?: string } | null)?.from;
  return <Navigate to={'/account/subscription?product=' + product+(from===notificationPath?'&from=notifications':'')} replace
    state={from === notificationPath ? { from } : undefined} />;
}

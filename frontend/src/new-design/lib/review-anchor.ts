/** Only public review IDs are used; no author or private lesson metadata. */
const safeId = /^[A-Za-z0-9_-]{1,40}$/u;

export function reviewAnchor(id: string, reply = false): string | undefined {
  return safeId.test(id) ? (reply ? 'review-reply-' : 'review-') + id : undefined;
}

export function isReviewAnchor(hash: string): boolean {
  return /^#review-(?:reply-)?[A-Za-z0-9_-]{1,40}$/u.test(hash);
}

export function publishedReviewPath(tutorId: string, reviewId: string, reply = false): string {
  return '/teachers/' + tutorId + '#' + (reviewAnchor(reviewId, reply) ?? 'profile-reviews');
}

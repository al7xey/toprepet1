import { describe, expect, it } from 'vitest';
import { isReviewAnchor, publishedReviewPath, reviewAnchor } from './review-anchor';

describe('public review anchors', () => {
  it('distinguishes a review and its reply without private metadata', () => {
    expect(publishedReviewPath('teacher','rv-abc')).toBe('/teachers/teacher#review-rv-abc');
    expect(publishedReviewPath('teacher','rv-abc',true)).toBe('/teachers/teacher#review-reply-rv-abc');
    expect(isReviewAnchor('#review-rv-abc')).toBe(true);
    expect(isReviewAnchor('#review-reply-rv-abc')).toBe(true);
    expect(isReviewAnchor('#profile-reviews')).toBe(false);
  });
  it.each(['','a#private','../a','a b','a'.repeat(41)])('uses the public section for noncanonical id %s',id => {
    expect(reviewAnchor(id)).toBeUndefined();
    expect(publishedReviewPath('teacher',id)).toBe('/teachers/teacher#profile-reviews');
  });
});

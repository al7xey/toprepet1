import type { Placement } from '../api/types';

// `visible` confirms catalogue visibility/new contacts, not access to a public
// profile link. The server allows a published, unpaused link-only profile to be read.
export function isLinkOnlyPlacement(placement: Placement | undefined): boolean {
  return placement?.published === true && placement.pro?.visibility === 'link';
}

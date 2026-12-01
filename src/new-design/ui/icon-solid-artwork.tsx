import type { ReactNode } from 'react';

/** Filled counterparts for selected dock items, with white internal details. */
const ink = 'var(--icon-ink,#111)';
export const solidIconArtwork: Record<string, ReactNode> = {
  book: <><path fill={ink} stroke="none" d="M2.5 5.5C5 4 8.5 4 12 6.5c3.5-2.5 7-2.5 9.5-1v13c-2.5-1.5-6-1.5-9.5 1-3.5-2.5-7-2.5-9.5-1z" /><path d="M12 7v11" stroke="white" style={{ strokeWidth: 1.4 }} /></>,
  chat: <path fill={ink} stroke="none" d="M12 3.5c5.2 0 9 3.2 9 7.5s-3.8 7.5-9 7.5c-1.1 0-2.1-.2-3.1-.5L4.5 20l1.3-3.9C4 14.7 3 12.9 3 11c0-4.3 3.8-7.5 9-7.5Z" />,
  'circle-check': <><circle cx="12" cy="12" r="9" fill={ink} stroke="none" /><path d="m8 12.5 2.8 2.8 5.2-5.8" stroke="white" style={{ strokeWidth: 1.8 }} /></>,
  cal: <><rect x="3.5" y="5" width="17" height="15.5" rx="4" fill={ink} stroke="none" /><path d="M4 10h16" stroke="white" style={{ strokeWidth: 1.4 }} /><path d="M8 3v4M16 3v4" /></>,
  flag: <><path d="M6 21V4" /><path d="M6 5h11l-2 4 2 4H6Z" fill={ink} stroke="none" /></>,
  star: <path fill={ink} stroke="none" d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1-5.4-2.9-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8Z" />,
  school: <><path fill={ink} stroke="none" d="m3 10 9-5 9 5-9 5Zm4 4 5 2.8 5-2.8v3c0 1-2.2 2.5-5 2.5S7 18 7 17Z" /><path d="M21 10v6" /></>,
  doc: <><path fill={ink} stroke="none" d="M6 3.5h8l4 4v13H6Z" /><path d="M9 12h6M9 16h6" stroke="white" style={{ strokeWidth: 1.4 }} /></>,
};

import { Stars } from '../../ui';
import './workspace-records.css';

/** One quiet glass surface per subject; each number keeps its own accessible label. */
export function MetricStrip({ entries }: { entries: [number, string][] }) {
  return <dl className="wr-metrics">{entries.map(([value, label]) => (
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  ))}</dl>;
}

export function ReviewByline({ author, note, date, rating, focusable }: {
  author: string; note?: string; date: string; rating: number; focusable?: boolean;
}) {
  return <header className="wr-byline">
    <div><h2 className="trk-cardtitle" data-review-author={focusable ? true : undefined} tabIndex={focusable ? -1 : undefined}>{author}</h2>
      <p className="muted">{[note, date].filter(Boolean).join(' · ')}</p></div>
    <Stars value={rating} label />
  </header>;
}

import type { ReactNode } from 'react';
import { Avatar } from '../../ui';
import './member-records.css';

/** Only the two entity directories: put the person before the lesson metadata. */
export function MemberIdentity({ name, detail, photo }: { name: string; detail?: string; photo?: string | null }) {
  return (
    <header className="mr-identity">
      <Avatar size={44} name={name} photo={photo} />
      <div>
        <h2 className="mr-title">{name}</h2>
        {detail && <p>{detail}</p>}
      </div>
    </header>
  );
}

export function MemberFacts({ entries }: { entries: [string, ReactNode][] }) {
  return (
    <dl className="mr-facts">{entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  );
}

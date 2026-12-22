import { Icon } from './icon';
import './removable-choice.css';

export function RemovableChoice({ label, removeLabel, onRemove, className }: { label: string; removeLabel:string; onRemove:() => void; className:string }) {
  return <span className={className}><span className="trh-applied-label">{label}</span>
    <button type="button" className="trh-applied-x" onClick={onRemove} aria-label={removeLabel}><Icon name="x" size={14} /></button>
  </span>;
}

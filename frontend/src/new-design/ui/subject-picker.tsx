import { useState } from 'react';
import { subjects as catalog } from '../../entities/lesson';
import { Button, OptionChips, TextField } from './kit';

const BASE = catalog.filter((s) => s !== 'Другой предмет');
const MAX_CUSTOM_LENGTH = 60;

/**
 * Выбор предметов: готовый список и своё название. Названия, которых нет в списке, показываются
 * такими же кнопками, чтобы их можно было снять, а не искать в тексте.
 */
export function SubjectPicker({ value, onChange, label = 'Предметы', max = 12 }: { value: string[]; onChange: (next: string[]) => void; label?: string; max?: number }) {
  const [custom, setCustom] = useState('');
  const extra = value.filter((s) => !BASE.includes(s as (typeof BASE)[number]));
  const options = [...BASE, ...extra];
  const name = custom.trim().replace(/\s+/g, ' ');
  const atLimit = value.length >= max;
  const add = () => {
    if (!name || atLimit) return;
    const known = options.find((s) => s.toLowerCase() === name.toLowerCase());
    const next = known ?? name.charAt(0).toUpperCase() + name.slice(1);
    if (!value.includes(next) && value.length < max) onChange([...value, next]);
    setCustom('');
  };
  return (
    <div className="trk-subject-picker">
      <OptionChips multiple options={options} value={value} onChange={onChange} label={label}
        isDisabled={(subject) => atLimit && !value.includes(subject)} />
      <output className="muted sm">{atLimit ? `Выбрано ${value.length} из ${max}. Чтобы выбрать другой предмет, снимите один из выбранных.` : `Выбрано ${value.length} из ${max}`}</output>
      <div className="trk-subject-add">
        <TextField label="Другой предмет" placeholder="Например, шахматы" value={custom} maxLength={MAX_CUSTOM_LENGTH}
          onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <Button variant="fill" onClick={add} disabled={!name || atLimit}>Добавить</Button>
      </div>
    </div>
  );
}

import { Button } from './index';

export function StudyActions({ draft }: { draft: (value: string) => void }) {
  return (
    <div className="study-actions">
      {['Объясни иначе', 'Дай похожий пример'].map(label =>
        <Button key={label} type="button" size="s" variant="line" onClick={() => draft(label)}>{label}</Button>)}
    </div>
  );
}

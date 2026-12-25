import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { Button, Card, FormError, Status, useToast } from '../../ui';
import { bookingTimeLabel } from '../../lib/format';
import './ready-panel.css';

const OPTIONS: (30 | 60 | 120)[] = [30, 60, 120];

/** «Готов помочь сейчас»: включается на ограниченный срок и выключается сам. */
export function ReadyCard({ canEnable }: { canEnable: boolean }) {
  const toast = useToast();
  const status = useQuery('tutor-ready', () => api.getReady());
  const set = useMutation((minutes: 30 | 60 | 120) => api.setReady(minutes));
  const clear = useMutation(() => api.clearReady());
  const [submittedDuration, setSubmittedDuration] = useState<number | null>(null);
  const deadline = status.data?.until ? Date.parse(status.data.until) : NaN;
  const until = deadline > Date.now() ? status.data?.until : null;
  const reload = status.reload;
  useEffect(() => {
    // Teacher and pupil must see the same deadline, not the next clock minute.
    const ms = deadline - Date.now();
    const timeout = Number.isFinite(ms) && ms > 0 ? window.setTimeout(reload, ms) : undefined;
    // Another device can turn the marker off while this tab is in the background.
    const resume = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', resume);
    return () => { window.clearTimeout(timeout); document.removeEventListener('visibilitychange', resume); };
  }, [deadline, reload]);
  const apply = async (action: Promise<{ until: string | null } | undefined>, message: string) => {
    const next = await action;
    if (next) { status.setData(next); reload(); toast(message); }
  };
  const submit = async (minutes: 30 | 60 | 120) => {
    if (set.pending) return;
    clear.reset();
    setSubmittedDuration(minutes);
    try {
      await apply(set.run(minutes), `Вас видно ещё ${minutes} минут`);
    } finally { setSubmittedDuration(null); }
  };
  const turnOff = () => {
    if (clear.pending) return;
    set.reset();
    void apply(clear.run(), 'Отметка выключена');
  };
  // A hidden profile cannot start an availability marker. An existing marker
  // can still be turned off; the backend retains final authority.
  if (!canEnable && !until && !status.error) return null;
  return (
    <Card as="section" className="ready-card mr-ready-panel">
      <header className="mr-ready-head">
        <h2 className="trk-cardtitle">Готов помочь сейчас</h2>
        {until && <Status tone="ok">Активна</Status>}
      </header>
      {status.error ? (
        <div className="mr-ready-state">
          <FormError error={status.error} />
          <Button variant="line" onClick={status.reload}>Повторить</Button>
        </div>
      ) : (
        <>
          <div className="mr-ready-copy" aria-live="polite">
            {status.data === undefined ? 'Проверяем видимость отметки…' : until
              ? <>Включено до <time dateTime={until}>{bookingTimeLabel(until)} МСК</time>. {canEnable ? 'Вас видно в списке готовых помочь.' : 'Показ зависит от видимости вашей анкеты.'}</>
              : 'Ученики увидят вас в списке и смогут написать. Отметка выключится сама.'}
          </div>
          <div className={`mr-ready-actions ${until ? 'mr-ready-active' : ''}`}>
            {until
              ? <Button variant="line" loading={clear.pending} onClick={turnOff}>Выключить</Button>
              : OPTIONS.map((m) => <Button key={m} variant="line" loading={set.pending && submittedDuration === m} disabled={set.pending || status.data === undefined} onClick={() => void submit(m)} aria-label={m === 120 ? '2 часа' : `${m} минут`}>{m === 120 ? '2 часа' : `${m} мин`}</Button>)}
          </div>
        </>
      )}
      <FormError error={set.error ?? clear.error} />
    </Card>
  );
}

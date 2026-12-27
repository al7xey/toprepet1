import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { Button, Card, FormError, Status, useToast } from '../../ui';
import { bookingTimeLabel, bookingDayKey, bookingWhenLabel } from '../../lib/format';
import './ready-panel.css';

const OPTIONS: (30 | 60 | 120)[] = [30, 60, 120];
type ReadyAction = (typeof OPTIONS)[number] | null | 'check';
type ReadyState = { until: string | null };
const validReady = (value: ReadyState | null | undefined): value is ReadyState => !!value && (value.until === null || (typeof value.until === 'string' && Number.isFinite(Date.parse(value.until))));
const readyActive = (value: ReadyState) => value.until !== null && Date.parse(value.until) > Date.now();

/** «Готов помочь сейчас»: включается на ограниченный срок и выключается сам. */
export function ReadyCard({ canEnable }: { canEnable: boolean }) {
  const toast = useToast();
  const status = useQuery('tutor-ready', () => api.getReady());
  const [needsCheck, setNeedsCheck] = useState(false);
  const [submitted, setSubmitted] = useState<ReadyAction | undefined>();
  const [warning, setWarning] = useState<string | null>(null);
  const change = useMutation(async (action: ReadyAction) => {
    let failure: unknown;
    if (action !== 'check') {
      try {
        const result = await (action === null ? api.clearReady() : api.setReady(action));
        if (validReady(result)) return { result, recovered: false, warning: null };
      } catch (reason) { failure = reason; }
    }
    // POST sets a fresh deadline; repeating after a lost response may extend
    // it unintentionally. Reconcile only by reading, never replay a write.
    let result: ReadyState | null = null;
    try { result = await api.getReady(); } catch { /* No confirmed status yet. */ }
    if (!validReady(result)) {
      setNeedsCheck(true);
      throw new ApiError('Не удалось проверить статус отметки.');
    }
    const expected = action === 'check' || readyActive(result) === (action !== null);
    return { result, recovered: true, warning: expected ? null : failure instanceof ApiError ? failure.message : 'Изменение не подтверждено.' };
  });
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
  const apply = async (action: ReadyAction) => {
    if (change.pending || (needsCheck && action !== 'check') || (typeof action==='number'&&!canEnable)) return;
    setSubmitted(action);
    setWarning(null);
    try {
      const next = await change.run(action);
      if (!next) return;
      setNeedsCheck(false);
      setWarning(next.warning);
      status.setData(next.result);
      reload();
      if (next.warning) return;
      if (next.recovered) toast('Статус отметки обновлен', 'info');
      else toast(readyActive(next.result) ? 'Отметка включена' : 'Отметка выключена');
    } finally { setSubmitted(undefined); }
  };
  // A hidden profile cannot start an availability marker. An existing marker
  // can still be turned off; the backend retains final authority.
  if (!canEnable && !until && !status.error && !needsCheck) return null;
  return (
    <Card as="section" className="ready-card mr-ready-panel">
      <header className="mr-ready-head">
        <h2 className="trk-cardtitle">Готов помочь сейчас</h2>
        {until && !needsCheck && !status.error && <Status tone="ok">Активна</Status>}
      </header>
      {needsCheck ? (
        <div className="mr-ready-state">
          <FormError error={change.error ?? 'Статус отметки пока не подтвержден.'} />
          <Button loading={change.pending} onClick={() => void apply('check')}>Проверить статус</Button>
        </div>
      ) : status.error ? (
        <div className="mr-ready-state">
          <FormError error={status.error} />
          <Button variant="line" onClick={status.reload}>Повторить</Button>
        </div>
      ) : (
        <>
          <div className="mr-ready-copy" aria-live="polite">
            {status.data === undefined ? 'Проверяем видимость отметки…' : until
              ? <>Включено до <time dateTime={until}>{bookingDayKey(until)===bookingDayKey(new Date()) ? bookingTimeLabel(until) : bookingWhenLabel(until)} МСК</time>. {canEnable ? 'Вас видно в списке готовых помочь.' : 'Показ зависит от видимости вашей анкеты.'}</>
              : 'Ученики увидят вас в списке и смогут написать. Отметка выключится сама.'}
          </div>
          <div className={`mr-ready-actions ${until ? 'mr-ready-active' : ''}`}>
            {until
              ? <Button variant="line" loading={change.pending} onClick={() => void apply(null)}>Выключить</Button>
              : OPTIONS.map((m) => <Button key={m} variant="line" loading={change.pending && submitted === m} disabled={!canEnable || change.pending || status.data === undefined || status.loading} onClick={() => void apply(m)} aria-label={m === 120 ? '2 часа' : `${m} минут`}>{m === 120 ? '2 часа' : `${m} мин`}</Button>)}
          </div>
        </>
      )}
      {!needsCheck && <FormError error={change.error ?? warning} />}
    </Card>
  );
}

import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { Button, Card, FormError, useToast } from '../../ui';
import { timeLabel as clockLabel } from '../../lib/format';

const OPTIONS: (30 | 60 | 120)[] = [30, 60, 120];

/** «Готов помочь сейчас»: включается на ограниченный срок и выключается сам. */
export function ReadyCard() {
  const toast = useToast();
  const status = useQuery('tutor-ready', () => api.getReady());
  const set = useMutation((minutes: 30 | 60 | 120) => api.setReady(minutes));
  const clear = useMutation(() => api.clearReady());
  const until = status.data?.until && new Date(status.data.until).getTime() > Date.now() ? status.data.until : null;
  const apply = async (action: Promise<{ until: string | null } | undefined>, message: string) => { const next = await action; if (next) { status.setData(next); toast(message); } };
  return (
    <Card className="ready-card">
      <div className="ready-head">
        <b>Готов помочь сейчас</b>
        <span className="muted">{until ? `Включено до ${clockLabel(until)}. Вас видно в списке готовых помочь.` : 'Ученики увидят вас в списке и смогут написать. Отметка выключится сама.'}</span>
      </div>
      <div className="trk-actions">
        {until
          ? <Button variant="line" loading={clear.pending} onClick={() => void apply(clear.run(), 'Отметка выключена')}>Выключить</Button>
          : OPTIONS.map((m) => <Button key={m} variant="line" loading={set.pending} onClick={() => void apply(set.run(m), `Вас видно ещё ${m} минут`)}>{m === 120 ? '2 часа' : `${m} минут`}</Button>)}
      </div>
      <FormError error={set.error ?? clear.error} />
    </Card>
  );
}

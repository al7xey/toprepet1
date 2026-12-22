import '../shared/workspace-records.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Dispute, Lesson } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago, rub, lessonWhenLabel } from '../../lib/format';
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, QueryView, Rows, Status, Tabs, useToast, type Tone } from '../../ui';

type Item = Dispute & { lesson: Lesson };
const OPEN = (d: Dispute) => d.status === 'open' || d.status === 'tutor_replied';
const STATUS: Record<Dispute['status'], { tone: Tone; text: string }> = {
  open: { tone: 'wait', text: 'Ждём репетитора' },
  tutor_replied: { tone: 'info', text: 'Нужно решение' },
  resolved_refund: { tone: 'ok', text: 'В пользу ученика' },
  resolved_paid: { tone: 'ok', text: 'В пользу репетитора' },
};

/** Споры по урокам: прочитать обе стороны и принять решение. */
export default function AdminDisputesPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('status') === 'resolved' ? 'resolved' : 'open';
  const tabs = useRef<HTMLDivElement>(null);
  const restore = useRef(false);
  const list = useQuery('admin-disputes', () => api.adminDisputes());
  const count = list.data?.filter(OPEN).length ?? 0;
  const focusTab = () => tabs.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
  const retry = () => {
    focusTab();
    list.reload();
  };
  const decided = (next: Dispute) => {
    restore.current = true;
    list.setData((prev) => (prev ?? []).map((x) => x.id === next.id ? { ...x, ...next } : x));
  };
  useLayoutEffect(() => {
    if (!restore.current) return;
    // После решения исходной кнопки больше нет в открытой очереди.
    restore.current = false;
    focusTab();
  }, [list.data]);
  return (
    <AppLayout role="admin">
      <PageHeader title="Споры" actions={<Button to="/admin/chat-reports" variant="line" state={{ from: tab === 'resolved' ? '/admin/disputes?status=resolved' : '/admin/disputes' }}>Жалобы на чаты</Button>} />
      <div ref={tabs}>
        <Tabs items={[{ value: 'open', label: 'Открытые', count }, { value: 'resolved', label: 'Решённые' }]}
          value={tab} onChange={(value) => setParams(value === 'resolved' ? { status: value } : {})} />
      </div>
      <QueryView query={{ ...list, reload: retry }} empty={() => null}>
        {(items) => {
          const shown = items.filter((d) => (tab === 'open' ? OPEN(d) : !OPEN(d)));
          return shown.length === 0
            ? <EmptyState icon="flag" title={tab === 'open' ? 'Открытых споров нет' : 'Решённых споров пока нет'} />
            : <div className="trk-list">{shown.map((d) => <DisputeCard key={d.id} item={d} onChange={decided} />)}</div>;
        }}
      </QueryView>
    </AppLayout>
  );
}

function DisputeCard({ item, onChange }: { item: Item; onChange: (d: Dispute) => void }) {
  const toast = useToast();
  const [outcome, setOutcome] = useState<'refund' | 'pay' | null>(null);
  const resolve = useMutation(async (value: 'refund' | 'pay') => {
    try {
      return { dispute: await api.adminResolveDispute(item.id, value), recovered: false };
    } catch (error) {
      // The response can be lost after commit, or another tab may have decided first.
      // Read the actual outcome once. Never replay a decision automatically.
      const current = await api.getDispute(item.id).catch(() => null);
      if (current?.id !== item.id || (current.status !== 'resolved_paid' && current.status !== 'resolved_refund')) throw error;
      return { dispute: current, recovered: true };
    }
  });
  const confirm = async () => {
    if (!outcome) return;
    const done = await resolve.run(outcome);
    if (!done) return;
    onChange(done.dispute);
    setOutcome(null);
    if (done.recovered) toast(`Спор уже решён. ${STATUS[done.dispute.status].text}`, 'info');
    else toast('Решение сохранено, стороны получили уведомление');
  };
  const l = item.lesson;
  return (
    <Card>
      <div className="wr-placement-head"><h2 className="trk-cardtitle wr-record-name">{item.reason}</h2><Status tone={STATUS[item.status].tone}>{STATUS[item.status].text}</Status></div>
      <div><h3 className="wr-side-title">Обращение ученика</h3><p className="wr-review-text">{item.text}</p></div>
      <Rows rows={[
        ['Урок', `${l.subject}, ${lessonWhenLabel(l.start)}`],
        ['Ученик', l.studentName],
        ['Репетитор', l.tutorName],
        ['Сумма', rub(l.price)],
        ['Создан', ago(item.createdAt)],
      ]} />
      {item.tutorReply ? <div className="trk-reply"><h3 className="wr-side-title">Ответ репетитора</h3><p className="wr-review-text">{item.tutorReply}</p></div> : OPEN(item) && <p className="muted">Репетитор ещё не ответил. Можно принять решение и без ответа.</p>}
      {item.resolution && <p className="cap"><b>Решение:</b> {item.resolution}</p>}
      {OPEN(item) && (
        <div className="trk-actions">
          <Button size="s" onClick={() => setOutcome('refund')}>Решить в пользу ученика</Button>
          <Button size="s" variant="line" onClick={() => setOutcome('pay')}>Решить в пользу репетитора</Button>
        </div>
      )}
      <ConfirmDialog open={!!outcome} error={resolve.error}
        onClose={() => { if (!resolve.pending) { resolve.reset(); setOutcome(null); } }}
        onConfirm={() => void confirm()} pending={resolve.pending}
        title={outcome === 'refund' ? 'Решить в пользу ученика?' : 'Решить в пользу репетитора?'}
        text={<><strong>{outcome === 'refund' ? l.studentName : l.tutorName}</strong>{' · '}{l.subject}, {lessonWhenLabel(l.start)}.<br />Обе стороны получат уведомление. TopRepet не переводит деньги.</>} confirmLabel="Подтвердить" />
    </Card>
  );
}

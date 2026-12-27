import '../shared/workspace-records.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Dispute, Lesson } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago, rub, lessonWhenLabel } from '../../lib/format';
import { Button, Card, ConfirmDialog, EmptyState, FormError, PageHeader, QueryView, Rows, SearchField, Status, Tabs, useToast, type Tone } from '../../ui';
import { QueueAccessLost, queueAccessLost } from './queue-access';
import {queueSearch} from './queue-search';

type Item = Dispute & { lesson: Lesson };
const OPEN = (d: Dispute) => d.status === 'open' || d.status === 'tutor_replied';
const RESOLVED = (d: Dispute) => d.status === 'resolved_paid' || d.status === 'resolved_refund';
type Outcome = 'refund' | 'pay';
type DecisionResult = { kind: 'resolved'; dispute: Dispute; recovered: boolean } | { kind: 'open'; dispute: Dispute } | { kind: 'missing' } | { kind: 'denied' };
function inaccessible(error: unknown): DecisionResult | null {
  if (!(error instanceof ApiError)) return null;
  if (queueAccessLost(error.status)) return { kind: 'denied' };
  if (error.status === 404) return { kind: 'missing' };
  return null;
}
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
  const [accessLost, setAccessLost] = useState(false);
  // Keep the state per dispute, not in a dialog/card that unmounts on a tab switch.
  const [uncertain, setUncertain] = useState<ReadonlySet<string>>(new Set());
  const [working, setWorking] = useState<ReadonlySet<string>>(new Set());
  const lock = useRef(new Set<string>());
  const setCheckOnly = (id: string, value: boolean) => setUncertain(prev => {
    if (prev.has(id) === value) return prev;
    const next = new Set(prev);
    if (value) next.add(id); else next.delete(id);
    return next;
  });
  const begin = (id: string) => {
    if (lock.current.has(id)) return false;
    lock.current.add(id);
    setWorking(new Set(lock.current));
    return true;
  };
  const end = (id: string) => {
    lock.current.delete(id);
    setWorking(new Set(lock.current));
  };
  const count = list.data?.filter(OPEN).length ?? 0;
  const [query,setQuery]=useState('');
  const scope=(d:Dispute)=>tab==='open'?OPEN(d):!OPEN(d);
  const matches=(d:Item)=>queueSearch(query,d.lesson?.studentName,d.lesson?.tutorName,d.lesson?.subject,d.reason);
  const rank=(d:Item)=>d.status==='tutor_replied'?0:1;
  const order=(a:Item,b:Item)=>tab==='open'?rank(a)-rank(b)||a.createdAt.localeCompare(b.createdAt):b.createdAt.localeCompare(a.createdAt);
  const focusTab = () => tabs.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
  const retry = () => {
    focusTab();
    list.reload();
  };
  const decided = (next: Dispute) => {
    restore.current = RESOLVED(next);
    list.setData((prev) => (prev ?? []).map((x) => x.id === next.id ? { ...x, ...next } : x));
  };
  const removed = (id: string) => {
    setCheckOnly(id, false);
    restore.current = true;
    list.setData((prev) => (prev ?? []).filter((item) => item.id !== id));
  };
  useLayoutEffect(() => {
    if (!restore.current) return;
    // После решения исходной кнопки больше нет в открытой очереди.
    restore.current = false;
    if(document.activeElement===document.body)focusTab();
  }, [list.data]);
  if (accessLost || queueAccessLost(list.status)) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Споры" />
    <QueueAccessLost />
  </AppLayout>;
  if (list.status === 404) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Споры" />
    <QueryView query={{ ...list, data: undefined }}>{() => null}</QueryView>
  </AppLayout>;
  return (
    <AppLayout role="admin">
      <PageHeader className="admin-workspace-heading" title="Споры" actions={<Button to="/admin/chat-reports" variant="line" state={{ from: tab === 'resolved' ? '/admin/disputes?status=resolved' : '/admin/disputes' }}>Жалобы на чаты</Button>} />
      <div ref={tabs}>
        <Tabs items={[{ value: 'open', label: 'Открытые', count }, { value: 'resolved', label: 'Решённые' }]}
          value={tab} onChange={(value) => setParams(value === 'resolved' ? { status: value } : {})} />
      </div>
      {list.data && list.data.length>0&&<div className="admin-queue-tools admin-queue-tools--search">
        <SearchField label="Поиск споров" placeholder="Участник, предмет или причина" value={query} onChange={setQuery}/>
        <div className="admin-queue-summary"><output>Найдено: {list.data.filter(d=>scope(d)&&matches(d)).length} из {list.data.filter(scope).length}</output>{tab==='open'&&<span>Сначала споры с ответом</span>}{query.trim()&&<Button size="s" variant="line" onClick={()=>setQuery('')}>Сбросить поиск</Button>}</div>
      </div>}
      <QueryView query={{ ...list, reload: retry }} empty={() => null}>
        {(items) => {
          const shown = items.filter(scope).filter(matches).sort(order);
          return shown.length === 0
            ? <EmptyState icon={query.trim()?'search':'flag'} title={query.trim()?'Споры не найдены':tab === 'open' ? 'Открытых споров нет' : 'Решённых споров пока нет'} actions={query.trim()?<Button variant="line" onClick={()=>setQuery('')}>Все споры</Button>:undefined} />
            : <div className="trk-list">{shown.map((d) => <DisputeCard key={d.id} item={d} onChange={decided}
              checkOnly={uncertain.has(d.id)} working={working.has(d.id)} onCheckOnly={(value) => setCheckOnly(d.id, value)}
              onBegin={() => begin(d.id)} onEnd={() => end(d.id)} onUnavailable={() => removed(d.id)} onDenied={() => setAccessLost(true)} />)}</div>;
        }}
      </QueryView>
    </AppLayout>
  );
}

function DisputeCard({ item, onChange, checkOnly, working, onCheckOnly, onBegin, onEnd, onUnavailable, onDenied }: {
  item: Item; onChange: (d: Dispute) => void; checkOnly: boolean; working: boolean;
  onCheckOnly: (value: boolean) => void; onBegin: () => boolean; onEnd: () => void;
  onUnavailable: () => void; onDenied: () => void;
}) {
  const toast = useToast();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const resolve = useMutation(async (value: Outcome | null): Promise<DecisionResult> => {
    let failure: unknown;
    if (value !== null) {
      try {
        const saved = await api.adminResolveDispute(item.id, value);
        if (saved?.id === item.id && RESOLVED(saved)) return { kind: 'resolved', dispute: saved, recovered: false };
      } catch (error) {
        const unavailable = inaccessible(error);
        if (unavailable) return unavailable;
        failure = error;
      }
    }
    // The response can be lost after commit, or another moderator may decide
    // first. A failed reconciliation never enables another write blindly.
    let current: Dispute | null = null;
    try { current = await api.getDispute(item.id); }
    catch (error) {
      const unavailable = inaccessible(error);
      if (unavailable) return unavailable;
    }
    if (current?.id !== item.id || (!OPEN(current) && !RESOLVED(current))) {
      onCheckOnly(true);
      throw new ApiError('Не удалось проверить статус спора.');
    }
    onCheckOnly(false);
    if (OPEN(current)) {
      onChange(current);
      if (value !== null && failure) throw failure;
      return { kind: 'open', dispute: current };
    }
    return { kind: 'resolved', dispute: current, recovered: true };
  });
  const run = async (value: Outcome | null) => {
    if ((checkOnly && value !== null) || !onBegin()) return;
    try {
      const done = await resolve.run(value);
      if (!done) return;
      onCheckOnly(false);
      if (done.kind === 'denied') { setOutcome(null); onDenied(); return; }
      if (done.kind === 'missing') { setOutcome(null); onUnavailable(); toast('Спор недоступен', 'info'); return; }
      if (done.kind === 'open') { toast('Спор еще открыт. Можно принять решение.', 'info'); return; }
      onChange(done.dispute);
      setOutcome(null);
      if (done.recovered) toast(`Спор уже решён. ${STATUS[done.dispute.status].text}`, 'info');
      else toast('Решение сохранено, стороны получили уведомление');
    } finally { onEnd(); }
  };
  const pending = working || resolve.pending;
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
      {OPEN(item) && (checkOnly ? <div className="trk-form">
        <p className="muted">Статус решения не подтвержден.</p>
        {!outcome && <FormError error={resolve.error} />}
        <div className="trk-actions"><Button size="s" loading={pending} onClick={() => void run(null)}>Проверить статус</Button></div>
      </div> : pending && !outcome ? <output className="muted">Проверяем решение…</output> : (
        <div className="trk-actions">
          <Button size="s" disabled={pending} onClick={() => setOutcome('refund')}>Решить в пользу ученика</Button>
          <Button size="s" variant="line" disabled={pending} onClick={() => setOutcome('pay')}>Решить в пользу репетитора</Button>
        </div>
      ))}
      <ConfirmDialog open={!!outcome} error={resolve.error}
        onClose={() => { if (!pending) { resolve.reset(); setOutcome(null); } }}
        onConfirm={() => void run(checkOnly ? null : outcome)} pending={pending}
        title={checkOnly ? 'Проверить решение' : outcome === 'refund' ? 'Решить в пользу ученика?' : 'Решить в пользу репетитора?'}
        text={checkOnly ? 'Решение могло сохраниться. Сначала проверим статус.' : <><strong>{outcome === 'refund' ? l.studentName : l.tutorName}</strong>{' · '}{l.subject}, {lessonWhenLabel(l.start)}.<br />Обе стороны получат уведомление. TopRepet не переводит деньги.</>}
        confirmLabel={checkOnly ? 'Проверить статус' : 'Подтвердить'} />
    </Card>
  );
}

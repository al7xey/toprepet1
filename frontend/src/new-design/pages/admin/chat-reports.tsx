import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { ChatReport, ChatReportOutcome } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { moscowDateTime } from '../../lib/format';
import { Button, Card, CardTitle, ConfirmDialog, EmptyState, FormError, PageHeader, QueryView, Rows, Status, Tabs, TextField, useToast } from '../../ui';
import './chat-reports.css';
import { QueueAccessLost, queueAccessLost } from './queue-access';

const outcomes: Record<ChatReportOutcome, string> = { confirmed: 'Нарушение подтверждено', not_confirmed: 'Нарушение не подтверждено' };

export default function ChatReportsPage() {
  const [params, updateParams] = useSearchParams();
  const { state } = useLocation();
  // Фильтры и страницы жалоб не меняют вкладку споров, из которой пришёл администратор.
  const trail=Array.isArray(state?.reportPages)?state.reportPages.filter((entry:unknown):entry is string=>typeof entry==='string'):[];
  const setParams = (next: Record<string, string>, reportListCursor?: string, reportPages:string[]=trail) =>
    updateParams(next, { state: { ...state, reportListCursor, reportPages } });
  const id = params.get('id')?.trim() || '';
  const tab = params.get('status') === 'resolved' ? 'resolved' : 'open';
  // Маршрутизатор может ещё рисовать старую вкладку в момент быстрого Enter.
  const selectedTab = useRef<'open' | 'resolved'>(tab);
  useLayoutEffect(() => { selectedTab.current = tab; }, [tab]);
  const cursor = params.get('cursor') || undefined;
  // The last list page belongs to this visit, not to the shareable report URL.
  const listCursor = id ? (typeof state?.reportListCursor === 'string' ? state.reportListCursor : undefined) : cursor;
  const reports = useQuery(`chat-reports-${id}-${tab}-${cursor ?? ''}`, () => api.adminChatReports({ id, status: tab, cursor }));
  const title = useRef<HTMLHeadingElement>(null);
  const searchForm = useRef<HTMLFormElement>(null);
  const restoreSearchFocus = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (id || !restoreSearchFocus.current) return;
    restoreSearchFocus.current = false;
    const field = searchForm.current?.querySelector<HTMLInputElement>('input[name="id"]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [id]);
  const changedIndex = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (changedIndex.current === null) return;
    // Кнопка исчезает после решения. Не переносим Enter на действие другой жалобы.
    const numbers = list.current?.querySelectorAll<HTMLElement>('[data-report-number]');
    const target = numbers?.[changedIndex.current] ?? numbers?.[numbers.length - 1] ?? title.current;
    changedIndex.current = null;
    // Пока ждали ответ, администратор мог уже перейти к поиску или другой карточке.
    if (document.activeElement && document.activeElement !== document.body) return;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center' });
  }, [reports.data]);
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const number = String(new FormData(event.currentTarget).get('id') ?? '').trim();
    const status = selectedTab.current;
    // The operator may check the same number again when a report appears or changes.
    // Reusing the same URL is not a new useQuery key: explicitly refresh it.
    if (number === id && status === tab) {
      if (!reports.loading) reports.reload();
      return;
    }
    if (number) setParams({ id: number, status }, listCursor);
    else setParams(listCursor ? { status, cursor: listCursor } : { status });
  };

  const resetSearch = () => {
    restoreSearchFocus.current = true;
    setParams(listCursor ? { status: tab, cursor: listCursor } : { status: tab });
  };
  const pageTo = (cursor?: string, pages:string[]=[]) => {
    // Навигационная кнопка исчезнет при загрузке новой страницы.
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    setParams(cursor ? { status: tab, cursor } : { status: tab },undefined,pages);
  };

  if (queueAccessLost(reports.status)) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Жалобы на чаты" back={{to:'/admin/disputes', label:'Споры'}} />
    <QueueAccessLost />
  </AppLayout>;

  return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" titleRef={title} title="Жалобы на чаты" back={{ to: '/admin/disputes', label: 'Споры' }} />
    <div className="trk-report-controls">
      <p className="admin-report-privacy cap">Содержание переписки не показывается.</p>
      <div className="trk-report-toolbar">
        <form ref={searchForm} className="trk-report-search" onSubmit={search}>
          <TextField key={id} name="id" label="Номер обращения" placeholder="Из сообщения о жалобе" defaultValue={id} maxLength={40} />
          <div className="trk-actions"><Button type="submit">Найти</Button>{id && <Button variant="line" onClick={resetSearch}>{listCursor ? 'Вернуться к результатам' : 'Сбросить поиск'}</Button>}</div>
        </form>
      </div>
      {!id && <Tabs items={[{ value: 'open', label: 'Открытые' }, { value: 'resolved', label: 'Рассмотренные' }]} value={tab} onChange={(status) => { selectedTab.current = status; setParams({ status },undefined,[]); }} />}
    </div>
    <QueryView query={reports}>
      {({ items, nextCursor }) => {
        const pages = !id && (cursor || nextCursor) ? <div className="trk-actions">
          {trail.length>1&&<Button variant="line" onClick={()=>pageTo(trail[trail.length-1],trail.slice(0,-1))}>Предыдущая страница</Button>}
          {cursor && <Button variant="line" onClick={() => pageTo()}>В начало</Button>}
          {nextCursor && <Button onClick={() => pageTo(nextCursor,[...trail,cursor??''])}>Следующие жалобы</Button>}
        </div> : null;
        if (!items.length) return <EmptyState icon="flag"
          title={id ? 'Жалоба с таким номером не найдена' : pages ? 'На этой странице жалоб нет' : 'Жалоб в этом списке пока нет'}
          actions={pages} />;
        return <div className="trk-list" ref={list}>
          {!id&&<output className="admin-queue-summary">{cursor?trail.length?`Страница ${trail.length+1}`:'Текущая страница':'Страница 1'} · Жалоб на странице: {items.length}</output>}
          {items.map((item, index) => <ChatReportCard key={item.id} item={item} onChange={(changed) => {
            changedIndex.current = index;
            reports.setData((prev) => ({
              nextCursor: prev?.nextCursor ?? null,
              items: (prev?.items ?? []).flatMap((entry) => entry.id === changed.id ? (!id && tab === 'open' && changed.resolvedAt ? [] : [changed]) : [entry]),
            }));
          }} />)}
          {pages}
        </div>;
      }}
    </QueryView>
  </AppLayout>;
}

function ChatReportCard({ item, onChange }: { item: ChatReport; onChange: (entry: ChatReport) => void }) {
  const participant = (role: 'Ученик' | 'Репетитор', name: string) => name?.trim() ? `${role}: ${name.trim()}` : role;
  const student = participant('Ученик', item.studentName);
  const tutor = participant('Репетитор', item.tutorName);
  const reporter = item.fromRole === 'student' ? student : item.fromRole === 'tutor' ? tutor : null;
  const counterpart = item.fromRole === 'student' ? tutor : item.fromRole === 'tutor' ? student : null;
  const toast = useToast();
  const [choice, setChoice] = useState<ChatReportOutcome | null>(null);
  const [submittedOutcome, setSubmittedOutcome] = useState<ChatReportOutcome>();
  const decision = useMutation(async (action: 'assign' | 'resolve', outcome?: ChatReportOutcome) => {
    try {
      return await api.adminChatReportDecision(item.id, action, outcome);
    } catch (error) {
      // Ответ мог потеряться после записи или решение уже приняли в другой вкладке.
      // Сверяем только эту жалобу. Не повторяем действие за администратора.
      const current = (await api.adminChatReports({ id: item.id }).catch(() => null))?.items[0];
      if (current?.id !== item.id) throw error;
      if (current.resolvedAt && current.outcome) {
        toast(`Жалоба уже рассмотрена. ${outcomes[current.outcome]}`, 'info');
        return current;
      }
      if (action === 'assign' && current.assignedToMe) return current;
      if (current.assigneeName && !current.assignedToMe) {
        toast('Обращение уже в работе у другого модератора', 'info');
        return current;
      }
      throw error;
    }
  });
  const apply = async (action: 'assign' | 'resolve', outcome?: ChatReportOutcome) => {
    if (decision.pending) return;
    setSubmittedOutcome(outcome);
    const result = await decision.run(action, outcome);
    setSubmittedOutcome(undefined);
    if (result) onChange(result);
  };
  return <Card>
    <div className="trk-exrow"><CardTitle>Жалоба</CardTitle><Status tone={item.resolvedAt ? 'ok' : 'wait'}>{item.resolvedAt ? 'Рассмотрена' : item.assigneeName ? 'В работе' : 'Новая'}</Status></div>
    <p data-report-number tabIndex={-1} className="cap" style={{ overflowWrap: 'anywhere' }}>Номер: <b>{item.id}</b></p>
    <p className="cap" style={{ overflowWrap: 'anywhere' }}>{item.reason}</p>
    <Rows rows={[
      ['От кого', reporter ?? 'Не указан'],
      [counterpart ? 'Собеседник' : 'Участники', counterpart ?? `${student}; ${tutor}`], ['Создана', <time key="created-at" dateTime={item.createdAt}>{moscowDateTime.format(new Date(item.createdAt))} МСК</time>],
      ['Дополнительно', item.blocked ? 'Запрошена блокировка диалога' : 'Блокировку не запрашивали'],
      ['Ответственный', item.assigneeName ?? 'Не назначен'],
    ]} />
    {item.outcome && <p className="cap"><b>Результат:</b> {outcomes[item.outcome]}</p>}
    {!item.assigneeName && !item.resolvedAt && <Button loading={decision.pending} onClick={() => void apply('assign')}>Взять в работу</Button>}
    {!item.resolvedAt && item.assignedToMe && <div className="trk-actions">
      <Button loading={decision.pending && submittedOutcome === 'confirmed'} disabled={decision.pending}
        onClick={() => setChoice('confirmed')}>Подтвердить нарушение</Button>
      <Button className="trk-report-negative" variant="line" loading={decision.pending && submittedOutcome === 'not_confirmed'} disabled={decision.pending}
        onClick={() => setChoice('not_confirmed')}>Не подтвердить</Button>
    </div>}
    <ConfirmDialog open={choice !== null} onClose={() => setChoice(null)}
      title={choice === 'confirmed' ? 'Подтвердить нарушение?' : 'Не подтверждать нарушение?'}
      text={`Жалоба № ${item.id}. После сохранения решение нельзя изменить.`}
      confirmLabel="Сохранить решение" onConfirm={() => {
        if (!choice) return;
        setChoice(null);
        void apply('resolve', choice);
      }} />
    <FormError error={decision.error} />
  </Card>;
}
